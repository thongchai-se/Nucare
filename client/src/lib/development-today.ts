import { describeFollowUpDue, type CareLevel } from "./care-level";

type Review = {
  studentUserId: string; studentName: string; studentCode: string | null; year: string;
  urgent: boolean; submittedAt: string;
};
type Crisis = { createdAt: string; student: { id: string; name: string; studentId: string | null; year: string } };
type Case = {
  id: string; studentUserId: string; studentName: string; studentCode: string; year: string;
  referralStatus: "PENDING" | "ACCEPTED" | "CLOSED"; isUrgent?: boolean; createdAt: string; updatedAtRaw?: string;
  acceptedByUserId?: string | null; careLevel?: CareLevel | null; followUpDueAt?: string | null;
  holder?: { name: string; mine: boolean } | null;
};

/** เรื่องที่รอรับของนักศึกษาที่คนอื่นดูแลอยู่ ผู้ใช้รับไม่ได้จึงไม่นับเป็นงานของตน */
const canAccept = ({ holder }: Pick<Case, "holder">) => holder?.mine !== false;

/** contact = ติดต่อนักศึกษา · accept = รับเคสที่ส่งมา · followUp = ติดตามเคสของตัวเอง */
export type DevelopmentAction = "contact" | "accept" | "followUp";

/** signal = แชท AI พบข้อความวิกฤต */
export type DevelopmentTask<R, C, S = Crisis> = { rank: number; at: string } & (
  | { action: "contact"; review: R; signal?: undefined }
  | { action: "contact"; signal: S; review?: undefined }
  | { action: "accept" | "followUp"; case: C }
);

export type DevelopmentPerson<R, C, S = Crisis> = {
  studentId: string;
  name: string;
  code: string | null;
  year: string;
  tasks: DevelopmentTask<R, C, S>[];
};

const byRank = (left: { rank: number; at: string }, right: { rank: number; at: string }) =>
  left.rank - right.rank || Date.parse(left.at) - Date.parse(right.at);

/**
 * งานที่เจ้าหน้าที่คนนี้ต้องทำเอง หนึ่งแถวต่อนักศึกษา ด่วนก่อน แล้วเรียงจากที่ค้างนานสุด
 * upcoming คือเคสของตัวเองที่ยังไม่ถึงรอบ เคสของเพื่อนร่วมทีมไม่อยู่ในทั้งสองรายการ
 */
export function buildDevelopmentToday<R extends Review, C extends Case, S extends Crisis = Crisis>(input: {
  signals?: readonly S[];
  /** ผลที่ต้องติดต่อก่อน กรองมาแล้ว */
  reviews: readonly R[];
  cases: readonly C[];
  currentUserId: string;
  now: Date;
}): { people: DevelopmentPerson<R, C, S>[]; upcoming: C[] } {
  const people = new Map<string, DevelopmentPerson<R, C, S>>();
  const upcoming: C[] = [];
  const add = (source: Pick<Review, "studentUserId" | "studentName" | "studentCode" | "year">, task: DevelopmentTask<R, C, S>) => {
    const person = people.get(source.studentUserId) ?? {
      studentId: source.studentUserId, name: source.studentName, code: source.studentCode, year: source.year, tasks: [],
    };
    person.tasks.push(task);
    people.set(source.studentUserId, person);
  };

  for (const signal of input.signals ?? []) {
    const { id, name, studentId, year } = signal.student;
    add({ studentUserId: id, studentName: name, studentCode: studentId, year }, { action: "contact", signal, at: signal.createdAt, rank: 0 });
  }
  for (const review of input.reviews) {
    add(review, { action: "contact", review, at: review.submittedAt, rank: review.urgent ? 0 : 1 });
  }
  for (const item of input.cases) {
    if (item.referralStatus === "PENDING") {
      if (canAccept(item)) add(item, { action: "accept", case: item, at: item.createdAt, rank: item.isUrgent ? 0 : 2 });
    } else if (item.referralStatus === "ACCEPTED" && item.acceptedByUserId === input.currentUserId) {
      if (describeFollowUpDue(item.followUpDueAt, input.now)?.due) {
        add(item, { action: "followUp", case: item, at: item.followUpDueAt!, rank: 2 });
      } else if (!item.careLevel) {
        // ยังไม่เลือกสี ระบบจึงไม่รู้ว่าต้องเตือนเมื่อไร
        add(item, { action: "followUp", case: item, at: item.updatedAtRaw ?? item.createdAt, rank: 3 });
      } else {
        upcoming.push(item);
      }
    }
  }

  for (const person of people.values()) person.tasks.sort(byRank);
  const dueTime = ({ followUpDueAt }: C) => (followUpDueAt ? Date.parse(followUpDueAt) : Number.MAX_SAFE_INTEGER);
  return {
    people: [...people.values()].sort((left, right) => byRank(left.tasks[0], right.tasks[0])),
    upcoming: upcoming.sort((left, right) => dueTime(left) - dueTime(right)),
  };
}

/** แถวที่แสดงตามกลุ่มที่เลือก null = ทุกกลุ่ม แต่ละคนมีงานหลักหนึ่งอย่าง ที่เหลือบอกไว้ในแถว */
export function developmentRows<R, C, S>(people: readonly DevelopmentPerson<R, C, S>[], action: DevelopmentAction | null) {
  return people.flatMap((person) => {
    const main = action ? person.tasks.find((task) => task.action === action) : person.tasks[0];
    return main ? [{ person, main, others: person.tasks.filter((task) => task !== main) }] : [];
  });
}

/** รอเกิน 3 วัน ใช้ตัวเลขเดียวกับ REFERRAL_UNACCEPTED ใน OVERDUE_RULES ฝั่ง server */
export const isLate = (at: string, now: Date): boolean => now.getTime() - Date.parse(at) > 3 * 86_400_000;

/** งานค้างที่คนอื่นเป็นผู้ทำ ตัดเคสที่อยู่ในรายการงานของตัวเองแล้ว */
export function othersOverdue<T extends { caseId: string | null }>(
  items: readonly T[],
  cases: readonly Pick<Case, "id" | "referralStatus" | "acceptedByUserId" | "holder">[],
  currentUserId: string,
): T[] {
  const mine = new Set(cases
    .filter((item) => (item.referralStatus === "PENDING" && canAccept(item)) || item.acceptedByUserId === currentUserId)
    .map(({ id }) => id));
  return items.filter(({ caseId }) => !caseId || !mine.has(caseId));
}
