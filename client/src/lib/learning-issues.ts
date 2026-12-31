import { z } from "zod";
import { UI_STATUS_ACTIVE, UI_STATUS_DONE, UI_STATUS_PENDING } from "./ui-classes";

export type LearningIssueType = "COURSE" | "PRACTICE";
export type LearningIssueCategory = "ABSENCE" | "PERFORMANCE" | "ASSIGNMENT" | "ADJUSTMENT" | "REGISTRATION" | "OTHER";
export type LearningStepOwner = "STUDENT" | "ADVISOR" | "INSTRUCTOR" | "REGISTRAR";

/** ขั้นตอนที่นักศึกษาเห็น ไม่มีผลที่อาจารย์บันทึก */
export type StudentLearningStep = { id: string; title: string; owner: LearningStepOwner; dueAt: string | null; doneAt: string | null };
export type StudentLearningPlan = { id: string; type: LearningIssueType; courseCode: string | null; courseName: string; steps: StudentLearningStep[] };

export type LearningStep = StudentLearningStep & { result: string | null };
export type LearningIssue = {
  id: string;
  type: LearningIssueType;
  category: LearningIssueCategory;
  courseCode: string | null;
  courseName: string;
  practiceSite: string | null;
  absenceCount: number | null;
  occurredAt: string;
  createdAt: string;
  details: string;
  resolvedAt: string | null;
  resolutionNote: string | null;
  resolvedByName: string | null;
  reporterName: string;
  isReporter: boolean;
  isAdvisee: boolean;
  /** ผู้ใช้ต้องดูแลเรื่องต่อ คือที่ปรึกษา หรือผู้แจ้งเมื่อนักศึกษายังไม่มีที่ปรึกษา */
  isResponsible: boolean;
  student: { id: string; name: string; studentId: string | null; studyYear: number | null; section: string | null };
  steps: LearningStep[];
};

export const LEARNING_TYPE_LABEL: Record<LearningIssueType, string> = { COURSE: "การเรียนรายวิชา", PRACTICE: "การฝึกปฏิบัติ" };

/** หัวข้อปัญหาของแต่ละประเภท เรียงตามที่แสดงในฟอร์ม การลงทะเบียนมีเฉพาะรายวิชา */
export const LEARNING_CATEGORIES: Record<LearningIssueType, ReadonlyArray<{ value: LearningIssueCategory; label: string }>> = {
  COURSE: [
    { value: "ABSENCE", label: "ขาดเรียน" },
    { value: "PERFORMANCE", label: "ผลการเรียนต่ำ" },
    { value: "ASSIGNMENT", label: "ส่งงานไม่ครบ" },
    { value: "ADJUSTMENT", label: "ปรับตัวกับการเรียนยาก" },
    { value: "REGISTRATION", label: "การลงทะเบียนเรียน" },
    { value: "OTHER", label: "อื่น ๆ" },
  ],
  PRACTICE: [
    { value: "ABSENCE", label: "ขาดฝึก" },
    { value: "PERFORMANCE", label: "ผลการฝึกไม่ผ่านเกณฑ์" },
    { value: "ASSIGNMENT", label: "ส่งงานไม่ครบ" },
    { value: "ADJUSTMENT", label: "ปรับตัวกับแหล่งฝึกยาก" },
    { value: "OTHER", label: "อื่น ๆ" },
  ],
};

export const STEP_OWNER_LABEL: Record<LearningStepOwner, string> = {
  STUDENT: "นักศึกษา", ADVISOR: "อาจารย์ที่ปรึกษา", INSTRUCTOR: "อาจารย์ผู้สอน/นิเทศ", REGISTRAR: "งานทะเบียน",
};

export const courseTitle = ({ courseCode, courseName }: { courseCode: string | null; courseName: string }): string =>
  [courseCode, courseName].filter(Boolean).join(" ");

/** ปัญหาแบบสั้น เช่น ขาดฝึก 3 ครั้ง */
export function learningProblem({ type, category, absenceCount }: Pick<LearningIssue, "type" | "category" | "absenceCount">): string {
  const label = LEARNING_CATEGORIES[type].find(({ value }) => value === category)?.label ?? "ปัญหาการเรียน";
  if (category === "OTHER") return type === "PRACTICE" ? "ปัญหาการฝึกอื่น ๆ" : "ปัญหาการเรียนอื่น ๆ";
  return absenceCount ? `${label} ${absenceCount.toLocaleString("th-TH")} ครั้ง` : label;
}

export type LearningStatus = "WAITING" | "HELPING" | "RESOLVED";
export const LEARNING_STATUS: Record<LearningStatus, { label: string; className: string }> = {
  WAITING: { label: "ยังไม่มีแผน", className: UI_STATUS_PENDING },
  HELPING: { label: "กำลังช่วยเหลือ", className: UI_STATUS_ACTIVE },
  RESOLVED: { label: "จบแล้ว", className: UI_STATUS_DONE },
};

export const learningStatus = ({ resolvedAt, steps }: Pick<LearningIssue, "resolvedAt"> & { steps: readonly unknown[] }): LearningStatus =>
  resolvedAt ? "RESOLVED" : steps.length ? "HELPING" : "WAITING";

const bangkokDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" });

/** ขั้นตอนที่ยังไม่เสร็จและเลยวันกำหนดแล้วตามปฏิทินไทย */
export const isStepOverdue = ({ dueAt, doneAt }: Pick<StudentLearningStep, "dueAt" | "doneAt">, now: Date): boolean =>
  Boolean(dueAt && !doneAt && bangkokDay.format(new Date(dueAt)) < bangkokDay.format(now));

/** สิ่งที่อาจารย์ต้องทำต่อ at คือเวลาที่เริ่มรอ คืน null เมื่อแผนเดินอยู่ตามกำหนดหรือจบแล้ว */
export type LearningNextAction = { state: "PLAN" | "DUE" | "CLOSE"; at: string; text: string };

export function learningNextAction(issue: LearningIssue, now: Date): LearningNextAction | null {
  if (issue.resolvedAt) return null;
  if (!issue.steps.length) return { state: "PLAN", at: issue.createdAt, text: "ยังไม่มีแผนช่วยเหลือ" };
  const late = issue.steps.filter((step) => isStepOverdue(step, now)).sort((left, right) => Date.parse(left.dueAt!) - Date.parse(right.dueAt!));
  if (late.length) return { state: "DUE", at: late[0].dueAt!, text: `เลยกำหนด: ${late[0].title}` };
  if (issue.steps.some(({ doneAt }) => !doneAt)) return null;
  const lastDone = issue.steps.map(({ doneAt }) => doneAt!).sort().at(-1)!;
  return { state: "CLOSE", at: lastDone, text: "ทำครบทุกขั้นตอนแล้ว รอปิดเรื่อง" };
}

/** จำนวนเรื่องที่ผู้ใช้ต้องทำต่อ ใช้เป็นป้ายบนเมนู */
export const countLearningActions = (issues: readonly LearningIssue[], now: Date): number =>
  issues.filter((issue) => issue.isResponsible && learningNextAction(issue, now)).length;

export const LEARNING_ACTION_LABEL: Record<LearningNextAction["state"], string> = { PLAN: "วางแผนช่วยเหลือ", DUE: "ดูแผน", CLOSE: "ปิดเรื่อง" };

export type LearningFilter = { search: string; scope: "ALL" | "ADVISEE" | "REPORTED"; status: "OPEN" | LearningStatus | "ALL" };

/** กรองรายการด้วยชื่อ รหัส รายวิชา ผู้เกี่ยวข้อง และสถานะ */
export function filterLearningIssues(issues: readonly LearningIssue[], { search, scope, status }: LearningFilter): LearningIssue[] {
  const needle = search.trim().toLowerCase();
  return issues.filter((issue) => {
    if (scope === "ADVISEE" && !issue.isAdvisee) return false;
    if (scope === "REPORTED" && !issue.isReporter) return false;
    if (status === "OPEN" ? issue.resolvedAt : status !== "ALL" && learningStatus(issue) !== status) return false;
    return !needle || [issue.student.name, issue.student.studentId, courseTitle(issue), learningProblem(issue)].join(" ").toLowerCase().includes(needle);
  });
}

export const formatLearningDate = (value: string | Date): string =>
  new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" }).format(new Date(value));

const required = (max: number, message: string) => z.string().trim().min(1, message).max(max, `ใส่ได้ไม่เกิน ${max.toLocaleString("th-TH")} ตัวอักษร`);

/** ตรวจฟอร์มแจ้งปัญหาก่อนส่ง เซิร์ฟเวอร์ตรวจซ้ำด้วยกฎเดียวกัน */
export const learningReportFormSchema = z
  .object({
    studentId: required(64, "เลือกนักศึกษา"),
    type: z.enum(["COURSE", "PRACTICE"]),
    category: z.enum(["ABSENCE", "PERFORMANCE", "ASSIGNMENT", "ADJUSTMENT", "REGISTRATION", "OTHER"], "เลือกปัญหาที่พบ"),
    absenceCount: z.string(),
    courseCode: z.string().trim().max(20, "รหัสวิชายาวเกินไป"),
    courseName: required(200, "กรอกชื่อวิชา"),
    practiceSite: z.string().trim().max(200, "ชื่อแหล่งฝึกยาวเกินไป"),
    occurredAt: required(10, "เลือกวันที่พบ"),
    details: required(2000, "เขียนรายละเอียด"),
  })
  .refine(({ category, absenceCount }) => category !== "ABSENCE" || /^([1-9]\d?|1\d\d|200)$/.test(absenceCount), {
    path: ["absenceCount"], message: "กรอกจำนวนครั้งที่ขาด 1–200",
  })
  .transform(({ absenceCount, courseCode, practiceSite, ...report }) => ({
    ...report,
    ...(report.category === "ABSENCE" ? { absenceCount: Number(absenceCount) } : {}),
    ...(courseCode ? { courseCode } : {}),
    ...(report.type === "PRACTICE" && practiceSite ? { practiceSite } : {}),
  }));
