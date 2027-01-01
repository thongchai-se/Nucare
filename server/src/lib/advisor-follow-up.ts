import type { CareProgress, Prisma } from "@prisma/client";
import { UNREACHED_CONTACT } from "./screening-follow-up";

/** ระยะที่อาจารย์เลือกติดตามอีกครั้งหลังพูดคุย นับเป็นวัน */
export const ADVISOR_FOLLOW_UP_DAYS = [7, 14, 30] as const;

/** วันติดตามที่ยังไม่ได้ทำ มีได้คนละหนึ่งรายการ */
export const openAdvisorFollowUpWhere = { nextDueAt: { not: null }, nextDoneAt: null } satisfies Prisma.CareRecordWhereInput;

/** ปิดวันติดตามที่รออยู่ เมื่อได้คุยแล้วหรือส่งต่อให้ทีมอื่นดูแล */
export const closeAdvisorFollowUps = (tx: Pick<Prisma.TransactionClient, "careRecord">, studentId: string, now: Date) =>
  tx.careRecord.updateMany({ where: { studentId, ...openAdvisorFollowUpWhere }, data: { nextDoneAt: now } });

export type AdvisorCareSummary = { nextFollowUpDueAt: Date | null; lastTalkedAt: Date | null; lastProgress: CareProgress | null };
const NO_CARE: AdvisorCareSummary = { nextFollowUpDueAt: null, lastTalkedAt: null, lastProgress: null };

const PROGRESS_TEXT: Record<CareProgress, string> = { BETTER: "อาการดีขึ้นกว่าครั้งก่อน", SAME: "อาการเหมือนครั้งก่อน", WORSE: "อาการแย่ลงกว่าครั้งก่อน" };
const thaiDate = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeZone: "Asia/Bangkok" });

/** ผลของการพูดคุยหนึ่งครั้งสำหรับประวัตินักศึกษา ไม่บอกวันติดตามที่หยุดก่อนถึงกำหนด เช่น ส่งต่อแล้ว */
export const advisorCareOutcome = ({ progress, nextDueAt, nextDoneAt }: {
  progress: CareProgress | null; nextDueAt: Date | null; nextDoneAt: Date | null;
}): string =>
  [progress ? PROGRESS_TEXT[progress] : "", nextDueAt && !(nextDoneAt && nextDoneAt < nextDueAt) ? `ติดตามอีกครั้ง ${thaiDate.format(nextDueAt)}` : ""].filter(Boolean).join(" · ");

/** วันติดตามครั้งต่อไปและการพูดคุยล่าสุดของนักศึกษาหลายคน ใช้สองคำสั่งเสมอ ไม่นับครั้งที่ติดต่อไม่ได้ */
export async function loadAdvisorCare(db: Pick<Prisma.TransactionClient, "careRecord">, studentIds: string[]) {
  const [open, talks] = await Promise.all([
    db.careRecord.findMany({
      where: { studentId: { in: studentIds }, ...openAdvisorFollowUpWhere }, select: { studentId: true, nextDueAt: true },
    }),
    db.careRecord.findMany({
      where: { studentId: { in: studentIds }, careType: { not: UNREACHED_CONTACT } },
      distinct: ["studentId"], orderBy: [{ studentId: "asc" }, { careDate: "desc" }, { createdAt: "desc" }],
      select: { studentId: true, careDate: true, progress: true },
    }),
  ]);
  const due = new Map(open.map(({ studentId, nextDueAt }) => [studentId, nextDueAt]));
  const talked = new Map(talks.map((talk) => [talk.studentId, talk]));
  return (studentId: string): AdvisorCareSummary => {
    const talk = talked.get(studentId);
    return talk || due.has(studentId)
      ? { nextFollowUpDueAt: due.get(studentId) ?? null, lastTalkedAt: talk?.careDate ?? null, lastProgress: talk?.progress ?? null }
      : NO_CARE;
  };
}
