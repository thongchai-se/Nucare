import { incomingSource, type IncomingSource } from "./incoming-alerts";
import { learningNextAction, type LearningIssue, type LearningNextAction } from "./learning-issues";

type Risk = "high" | "medium" | "normal" | "none";
type Student = { id: string; name: string; studentId: string | null; year: string; riskLevel: Risk };
type Review = {
  responseId: string; studentUserId: string; studentName: string; studentCode: string | null; year: string;
  riskLevel: "high" | "medium" | "normal"; urgent: boolean; submittedAt: string;
  followUp: "WAITING" | "ACKNOWLEDGED" | "FOLLOWED_UP";
};
type Alert = {
  id: string; type: string; sourceType: string | null; priority: string; status: string;
  studentId: string | null; title: string; createdAt: string;
};
type Consultation = {
  id: string; studentId: string; studentName: string; studentCode: string | null; year: string;
  status: string; createdAt: string; scheduledAt: string | null;
};

export type TodayTask<R, A, C> =
  | { kind: "review"; id: string; rank: number; at: string; review: R }
  | { kind: "alert"; id: string; rank: number; at: string; alert: A; source: IncomingSource }
  | { kind: "consultation"; id: string; rank: number; at: string; consultation: C }
  | { kind: "learning"; id: string; rank: number; at: string; issue: LearningIssue; next: LearningNextAction };

export type TodayPerson<R, A, C> = {
  key: string;
  /** null เมื่อเรื่องที่แจ้งไม่ผูกกับนักศึกษา */
  studentId: string | null;
  name: string;
  code: string | null;
  year: string;
  riskLevel: Risk;
  urgent: boolean;
  tasks: TodayTask<R, A, C>[];
};

const URGENT = 0;
const byRank = <T extends { rank: number; at: string }>(left: T, right: T) =>
  left.rank - right.rank || Date.parse(left.at) - Date.parse(right.at);

/**
 * รวมงานที่ที่ปรึกษาต้องทำเองเป็นหนึ่งแถวต่อนักศึกษา ด่วนก่อน แล้วเรียงจากที่ค้างนานสุด
 * งานที่ทำเสร็จหรือรอคนอื่นไม่อยู่ในรายการ
 */
export function buildAdvisorToday<R extends Review, A extends Alert, C extends Consultation>(input: {
  students: readonly Student[];
  reviews: readonly R[];
  alerts: readonly A[];
  consultations: readonly C[];
  learningIssues: readonly LearningIssue[];
  now: Date;
}): { people: TodayPerson<R, A, C>[]; followedUp: R[] } {
  const students = new Map(input.students.map((student) => [student.id, student]));
  const people = new Map<string, TodayPerson<R, A, C>>();
  const add = (
    key: string,
    fallback: { studentId: string | null; name: string; code: string | null; year: string; riskLevel: Risk },
    task: TodayTask<R, A, C>,
  ) => {
    const known = students.get(key);
    const person = people.get(key) ?? {
      ...fallback,
      ...(known ? { name: known.name, code: known.studentId, year: known.year, riskLevel: known.riskLevel } : {}),
      key, urgent: false, tasks: [],
    };
    person.tasks.push(task);
    person.urgent ||= task.rank === URGENT;
    people.set(key, person);
  };

  for (const review of input.reviews) {
    if (review.followUp === "FOLLOWED_UP") continue;
    add(review.studentUserId, {
      studentId: review.studentUserId, name: review.studentName, code: review.studentCode, year: review.year, riskLevel: review.riskLevel,
    }, {
      kind: "review", id: review.responseId, at: review.submittedAt, review,
      rank: review.urgent ? URGENT : review.riskLevel === "high" ? 1 : 3,
    });
  }
  for (const alert of input.alerts) {
    const source = incomingSource(alert);
    if (!source || alert.status === "CLOSED") continue;
    add(alert.studentId ?? alert.id, {
      studentId: alert.studentId, name: alert.title, code: null, year: "", riskLevel: "none",
    }, {
      kind: "alert", id: alert.id, at: alert.createdAt, alert, source,
      rank: source === "chat" ? URGENT : alert.priority === "HIGH" || alert.priority === "CRITICAL" ? 1 : 2,
    });
  }
  for (const consultation of input.consultations) {
    if (!["PENDING", "ACCEPTED", "AWAITING_OUTCOME"].includes(consultation.status)) continue;
    add(consultation.studentId, {
      studentId: consultation.studentId, name: consultation.studentName, code: consultation.studentCode, year: consultation.year, riskLevel: "none",
    }, {
      kind: "consultation", id: consultation.id, consultation,
      at: consultation.status === "AWAITING_OUTCOME" ? consultation.scheduledAt ?? consultation.createdAt : consultation.createdAt,
      rank: consultation.status === "AWAITING_OUTCOME" ? 2 : 3,
    });
  }

  for (const issue of input.learningIssues) {
    const next = issue.isResponsible ? learningNextAction(issue, input.now) : null;
    if (!next) continue;
    const { student } = issue;
    add(student.id, {
      studentId: student.id, name: student.name, code: student.studentId, year: student.studyYear ? String(student.studyYear) : "", riskLevel: "none",
    }, { kind: "learning", id: issue.id, at: next.at, issue, next, rank: next.state === "CLOSE" ? 3 : 2 });
  }

  for (const person of people.values()) person.tasks.sort(byRank);
  return {
    people: [...people.values()].sort((left, right) => byRank(left.tasks[0], right.tasks[0])),
    followedUp: input.reviews.filter((review) => review.followUp === "FOLLOWED_UP" && !people.has(review.studentUserId)),
  };
}

/** สิ่งที่ต้องทำกับคนนี้ contact = คุยแล้วจดบันทึก หรือวางแผนช่วยเหลือการเรียน · outcome = จดผลนัดที่ผ่านแล้ว · schedule = นัดเวลา */
export type TodayAction = "contact" | "outcome" | "schedule";

const actionOf = <R, A, C extends { status: string }>(task: TodayTask<R, A, C>): TodayAction =>
  task.kind !== "consultation" ? "contact" : task.consultation.status === "AWAITING_OUTCOME" ? "outcome" : "schedule";

/** กลุ่มที่แสดงอยู่ ถ้าทำกลุ่มที่เลือกหมดแล้ว เลื่อนไปกลุ่มถัดไปที่ยังมีงาน */
export function activeTodayTab(picked: TodayAction | "done" | null, counts: Record<TodayAction | "done", number>): TodayAction | "done" | null {
  if (picked && counts[picked]) return picked;
  return (["contact", "outcome", "schedule"] as const).find((action) => counts[action]) ?? null;
}

/** เลือกขั้นต่อไปเพียงอย่างเดียวต่อคน คุยก่อน แล้วจดผลนัด แล้วค่อยนัดเวลา เรื่องที่เหลือนับไว้ */
export function nextStep<R, A, C extends { status: string }>(person: { tasks: readonly TodayTask<R, A, C>[] }) {
  const action = (["contact", "outcome", "schedule"] as const).find((step) => person.tasks.some((task) => actionOf(task) === step))!;
  const main = person.tasks.find((task) => actionOf(task) === action)!;
  return { action, main, others: person.tasks.filter((task) => task !== main) };
}

/** คนที่ต้องติดต่อก่อนคือเร่งด่วน เสี่ยงสูง หรือเรื่องแจ้งระดับรุนแรง ที่เหลือรอตอบตามลำดับ */
export const isContactFirst = (person: { tasks: readonly { rank: number }[] }): boolean => person.tasks[0].rank <= 1;

const bangkokDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" });
const bangkokTime = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hour12: false });
const bangkokDate = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", weekday: "long", day: "numeric", month: "short" });
const dayGap = (from: Date, to: Date) => Math.round((Date.parse(bangkokDay.format(to)) - Date.parse(bangkokDay.format(from))) / 86_400_000);

/** ระยะที่งานค้าง นับตามวันปฏิทินไทย */
export function waitingLabel(at: string, now: Date): string {
  const days = dayGap(new Date(at), now);
  return days <= 0 ? "วันนี้" : days === 1 ? "เมื่อวาน" : `${days.toLocaleString("th-TH")} วันแล้ว`;
}

type WaitingTask =
  | { kind: "review"; at: string; review: { followUp: string } }
  | { kind: "alert"; at: string; alert: { status: string } }
  | { kind: "consultation"; at: string; consultation: { status: string } }
  | { kind: "learning"; at: string; next: Pick<LearningNextAction, "state"> };

/** จำนวนวันที่รอได้ ใช้ตัวเลขเดียวกับ OVERDUE_RULES ฝั่ง server ที่ใช้เตือนงานค้าง */
const waitLimit = (task: WaitingTask): number => {
  if (task.kind === "review") return task.review.followUp === "ACKNOWLEDGED" ? 7 : 3;
  if (task.kind === "alert") return task.alert.status === "ACKNOWLEDGED" ? 7 : 3;
  // ขั้นตอนที่พ้นวันกำหนดถือว่าค้างทันที
  if (task.kind === "learning") return task.next.state === "DUE" ? 1 : task.next.state === "CLOSE" ? 7 : 3;
  return task.consultation.status === "AWAITING_OUTCOME" ? 2 : task.consultation.status === "ACCEPTED" ? 7 : 3;
};

/** งานที่รอที่ปรึกษานานเกินกำหนด */
export const isOverdue = (task: WaitingTask, now: Date): boolean => dayGap(new Date(task.at), now) >= waitLimit(task);

/** จัดนัดตามวันไทย วันและเวลาใกล้สุดก่อน */
export function groupAgendaByDay<T extends { scheduledAt: string }>(appointments: readonly T[], now: Date) {
  const days = new Map<string, { key: string; label: string; isToday: boolean; items: { time: string; appointment: T }[] }>();
  for (const appointment of [...appointments].sort((left, right) => Date.parse(left.scheduledAt) - Date.parse(right.scheduledAt))) {
    const date = new Date(appointment.scheduledAt);
    if (Number.isNaN(date.getTime())) continue;
    const key = bangkokDay.format(date);
    const gap = dayGap(now, date);
    const day = days.get(key) ?? {
      key, isToday: gap === 0, items: [],
      label: `${gap === 0 ? "วันนี้ " : gap === 1 ? "พรุ่งนี้ " : ""}${bangkokDate.format(date)}`,
    };
    day.items.push({ time: bangkokTime.format(date), appointment });
    days.set(key, day);
  }
  return [...days.values()];
}
