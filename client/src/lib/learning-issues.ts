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
  /** ที่ปรึกษาปัจจุบัน ว่างเมื่อนักศึกษายังไม่มีที่ปรึกษา */
  advisorNames: string[];
  reporterIsAdvisor: boolean;
  isReporter: boolean;
  /** ผู้ทำขั้นตอนของอาจารย์ผู้สอน ว่างเมื่อที่ปรึกษาบันทึกเองและยังไม่ได้เลือกใคร */
  instructorName: string | null;
  /** ผู้ใช้เป็นคนทำขั้นตอนของอาจารย์ผู้สอน */
  isInstructor: boolean;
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
  WAITING: { label: "รอวางแผน", className: UI_STATUS_PENDING },
  HELPING: { label: "กำลังช่วย", className: UI_STATUS_ACTIVE },
  RESOLVED: { label: "จบแล้ว", className: UI_STATUS_DONE },
};

export const learningStatus = ({ resolvedAt, steps }: Pick<LearningIssue, "resolvedAt"> & { steps: readonly unknown[] }): LearningStatus =>
  resolvedAt ? "RESOLVED" : steps.length ? "HELPING" : "WAITING";

const bangkokDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" });

/** ขั้นตอนที่ยังไม่เสร็จและเลยวันกำหนดแล้วตามปฏิทินไทย */
export const isStepOverdue = ({ dueAt, doneAt }: Pick<StudentLearningStep, "dueAt" | "doneAt">, now: Date): boolean =>
  Boolean(dueAt && !doneAt && bangkokDay.format(new Date(dueAt)) < bangkokDay.format(now));

/** ขั้นตอนนี้ผู้ใช้ต้องลงมือเอง งานทะเบียนไม่มีบัญชีในระบบ ผู้ดูแลเรื่องจึงเป็นคนประสาน */
export const isMyStep = ({ owner }: Pick<LearningStep, "owner">, issue: Pick<LearningIssue, "isResponsible" | "isInstructor">): boolean =>
  owner === "INSTRUCTOR" ? issue.isInstructor : owner !== "STUDENT" && issue.isResponsible;

/** ชื่อผู้รับผิดชอบขั้นตอนเท่าที่ระบบรู้ ถ้าไม่รู้ใช้ชื่อหน้าที่ */
export function stepOwnerName(owner: LearningStepOwner, issue: LearningIssue): string {
  if (owner === "INSTRUCTOR" && !issue.instructorName) return STEP_OWNER_LABEL.INSTRUCTOR;
  if (isMyStep({ owner }, issue) && owner !== "REGISTRAR") return "คุณ";
  if (owner === "ADVISOR" && issue.advisorNames.length) return issue.advisorNames.join(", ");
  if (owner === "INSTRUCTOR") return issue.instructorName!;
  return STEP_OWNER_LABEL[owner];
}

/** ตัวเลือกผู้รับผิดชอบในฟอร์ม บอกหน้าที่ต่อท้ายคุณ เพราะคนเดียวอาจเป็นทั้งที่ปรึกษาและผู้แจ้ง */
export const stepOwnerOption = (owner: LearningStepOwner, issue: LearningIssue): string =>
  stepOwnerName(owner, issue) === "คุณ" ? `คุณ (${STEP_OWNER_LABEL[owner]})` : STEP_OWNER_LABEL[owner];

/** สิ่งที่ผู้ใช้คนนี้ต้องทำต่อ at คือเวลาที่เริ่มรอ คืน null เมื่อกำลังรอคนอื่นหรือจบแล้ว */
export type LearningNextAction = { state: "PLAN" | "DUE" | "STEP" | "CLOSE"; at: string; text: string; step?: LearningStep };

export function learningNextAction(issue: LearningIssue, now: Date): LearningNextAction | null {
  if (issue.resolvedAt) return null;
  const mine = issue.steps.find((step) => !step.doneAt && isMyStep(step, issue));
  const myTurn: LearningNextAction | null = mine
    ? { state: "STEP", at: mine.dueAt ?? issue.createdAt, text: `${mine.owner === "REGISTRAR" ? "ประสานงานทะเบียน" : mine.owner === "INSTRUCTOR" && !issue.instructorName ? "ประสานอาจารย์ผู้สอน" : "ถึงตาคุณ"}: ${mine.title}`, step: mine } : null;
  if (!issue.isResponsible) return myTurn;
  if (!issue.steps.length) return { state: "PLAN", at: issue.createdAt, text: "ยังไม่มีแผนช่วยเหลือ" };
  const late = issue.steps.filter((step) => isStepOverdue(step, now)).sort((left, right) => Date.parse(left.dueAt!) - Date.parse(right.dueAt!));
  if (late.length) return { state: "DUE", at: late[0].dueAt!, text: `เลยกำหนด: ${late[0].title}`, step: late[0] };
  if (issue.steps.some(({ doneAt }) => !doneAt)) return myTurn;
  const lastDone = issue.steps.map(({ doneAt }) => doneAt!).sort().at(-1)!;
  return { state: "CLOSE", at: lastDone, text: "ทำครบทุกขั้นตอนแล้ว รอปิดเรื่อง" };
}

/** จำนวนเรื่องที่ผู้ใช้ต้องทำต่อ ใช้เป็นป้ายบนเมนู */
export const countLearningActions = (issues: readonly LearningIssue[], now: Date): number =>
  issues.filter((issue) => learningNextAction(issue, now)).length;

/** แก้แผนและปิดเรื่องได้ อาจารย์ผู้สอนที่ถูกขอให้ช่วยทำได้เฉพาะขั้นตอนของตน ตรงกับ requirePlanner ฝั่งเซิร์ฟเวอร์ */
export const canPlanLearning = ({ isResponsible, isReporter }: Pick<LearningIssue, "isResponsible" | "isReporter">): boolean => isResponsible || isReporter;

/** บอกว่าใครแจ้งใคร และผู้ใช้อยู่ในหน้าที่ไหน คนเดียวกันเป็นได้ทั้งผู้สอนและที่ปรึกษาคนละเรื่อง */
export function learningRelation(issue: LearningIssue): { text: string; role: string } {
  const advisors = issue.advisorNames.join(", ");
  if (issue.isAdvisee) return { text: issue.isReporter ? "คุณบันทึกเอง" : `${issue.reporterName} แจ้งคุณ`, role: "คุณเป็นที่ปรึกษา" };
  if (issue.isReporter) {
    return advisors ? { text: `คุณแจ้ง ${advisors}`, role: "คุณเป็นผู้สอน" } : { text: "คุณบันทึกเอง", role: "นักศึกษายังไม่มีที่ปรึกษา คุณดูแลเรื่องนี้" };
  }
  // มีที่ปรึกษาหลายคนได้ ถ้าที่ปรึกษาบันทึกเองให้บอกเฉพาะคนนั้น
  return { text: `${issue.reporterIsAdvisor ? issue.reporterName : advisors || issue.reporterName} ขอให้คุณช่วย`, role: "คุณเป็นผู้สอน" };
}

/** บอกในบรรทัดเดียวว่าเรื่องอยู่ที่ใคร ทั้งผู้แจ้งและที่ปรึกษาอ่านแล้วรู้ว่าต้องทำอะไรหรือรอใคร */
export function learningNow(issue: LearningIssue, now: Date): string {
  if (issue.resolvedAt) return "จบแล้ว";
  const next = learningNextAction(issue, now);
  if (next) return next.text;
  const advisor = stepOwnerName("ADVISOR", issue);
  if (!issue.steps.length) return `รอ ${advisor} วางแผนช่วย`;
  const waiting = issue.steps.find(({ doneAt }) => !doneAt);
  return waiting ? `รอ${waiting.owner === "STUDENT" ? "นักศึกษา" : ` ${stepOwnerName(waiting.owner, issue)}`}: ${waiting.title}` : `ทำครบแล้ว รอ ${advisor} ปิดเรื่อง`;
}

export const LEARNING_STAGES = ["แจ้งเรื่อง", "วางแผน", "ช่วยตามแผน", "ปิดเรื่อง"] as const;
/** ลำดับของขั้นที่กำลังทำอยู่ใน LEARNING_STAGES เท่ากับความยาวเมื่อจบครบแล้ว */
export const learningStage = ({ resolvedAt, steps }: Pick<LearningIssue, "resolvedAt" | "steps">): number =>
  resolvedAt ? LEARNING_STAGES.length : !steps.length ? 1 : steps.some(({ doneAt }) => !doneAt) ? 2 : 3;

export type SuggestedStep = { title: string; owner: LearningStepOwner };
/** ขั้นตอนแนะนำตามปัญหาที่แจ้ง นักศึกษาเห็นข้อความนี้จึงเขียนเป็นกลาง */
export function suggestedSteps({ type, category }: Pick<LearningIssue, "type" | "category">): SuggestedStep[] {
  const practice = type === "PRACTICE";
  const talk = (title: string): SuggestedStep => ({ title, owner: "ADVISOR" });
  const teach = (title: string): SuggestedStep => ({ title, owner: "INSTRUCTOR" });
  const student = (title: string): SuggestedStep => ({ title, owner: "STUDENT" });
  switch (category) {
    case "ABSENCE":
      return [talk("คุยกันเรื่องสาเหตุที่ขาด"), teach(practice ? "กำหนดวันฝึกชดเชย" : "กำหนดงานหรือวันเรียนชดเชย"), student(practice ? "ฝึกชดเชยให้ครบ" : "เรียนหรือทำงานชดเชยให้ครบ")];
    case "PERFORMANCE":
      return [talk("คุยกันเรื่องวิธีเรียนและสิ่งที่ยังติดอยู่"), teach(practice ? "นัดฝึกทักษะที่ยังไม่ผ่านเพิ่ม" : "นัดทบทวนหัวข้อที่ยังไม่ผ่าน"), student(practice ? "ฝึกเพิ่มตามนัด" : "เข้าทบทวนตามนัด")];
    case "ASSIGNMENT":
      return [teach("แจ้งงานที่ค้างและกำหนดส่งใหม่"), student("ส่งงานที่ค้างให้ครบ"), talk("คุยกันเรื่องการจัดเวลา")];
    case "ADJUSTMENT":
      return [talk("คุยกันเรื่องสิ่งที่ทำให้ปรับตัวยาก"), teach(practice ? "จัดพี่เลี้ยงหรือปรับงานในแหล่งฝึก" : "ปรับวิธีเรียนหรือจับคู่เพื่อนช่วยเรียน"), student("ลองตามที่ตกลง แล้วบอกอาจารย์ว่าเป็นอย่างไร")];
    case "REGISTRATION":
      return [talk("ตรวจแผนการลงทะเบียนด้วยกัน"), { title: "ดำเนินการเรื่องลงทะเบียน", owner: "REGISTRAR" }, student("ตรวจผลการลงทะเบียน")];
    case "OTHER":
      return [talk("คุยกันและตกลงสิ่งที่จะช่วย"), student("ทำตามที่ตกลงกัน")];
  }
}

export const LEARNING_ACTION_LABEL: Record<LearningNextAction["state"], string> = { PLAN: "วางแผน", DUE: "เปิดแผน", STEP: "ทำต่อ", CLOSE: "ปิดเรื่อง" };

/** MINE และ OTHERS ไม่นับซ้ำกัน รวมกันคือเรื่องที่ยังไม่จบทั้งหมด */
export type LearningFilter = { search: string; status: "MINE" | "OTHERS" | "RESOLVED" };
/** เรื่องนี้รอผู้ใช้ รอคนอื่น หรือจบแล้ว */
export const learningTurn = (issue: LearningIssue, now: Date): LearningFilter["status"] =>
  issue.resolvedAt ? "RESOLVED" : learningNextAction(issue, now) ? "MINE" : "OTHERS";

/** กรองด้วยชื่อ รหัส รายวิชา ปัญหา และฝ่ายที่ต้องทำต่อ */
export function filterLearningIssues(issues: readonly LearningIssue[], { search, status }: LearningFilter, now: Date): LearningIssue[] {
  const needle = search.trim().toLowerCase();
  return issues.filter((issue) => {
    if (learningTurn(issue, now) !== status) return false;
    return !needle || [issue.student.name, issue.student.studentId, courseTitle(issue), learningProblem(issue)].join(" ").toLowerCase().includes(needle);
  });
}

export const formatLearningDate = (value: string | Date): string =>
  new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" }).format(new Date(value));

const required = (max: number, message: string) => z.string().trim().min(1, message).max(max, `ใส่ได้ไม่เกิน ${max.toLocaleString("th-TH")} ตัวอักษร`);

export const MAX_REPORTED_STUDENTS = 30;

/** ตรวจฟอร์มแจ้งปัญหาก่อนส่ง เซิร์ฟเวอร์ตรวจซ้ำด้วยกฎเดียวกัน จำนวนครั้งที่ขาดเป็นของแต่ละคน */
export const learningReportFormSchema = z
  .object({
    type: z.enum(["COURSE", "PRACTICE"]),
    category: z.enum(["ABSENCE", "PERFORMANCE", "ASSIGNMENT", "ADJUSTMENT", "REGISTRATION", "OTHER"], "เลือกปัญหาที่พบ"),
    courseCode: z.string().trim().max(20, "รหัสวิชายาวเกินไป"),
    courseName: required(200, "กรอกชื่อวิชา"),
    practiceSite: z.string().trim().max(200, "ชื่อแหล่งฝึกยาวเกินไป"),
    students: z.array(z.object({ studentId: z.string().min(1), absenceCount: z.string() })).min(1, "เลือกนักศึกษาอย่างน้อยหนึ่งคน")
      .max(MAX_REPORTED_STUDENTS, `แจ้งได้ครั้งละไม่เกิน ${MAX_REPORTED_STUDENTS} คน`),
    occurredAt: required(10, "เลือกวันที่พบ"),
    details: required(2000, "เขียนรายละเอียด"),
  })
  .refine(({ category, students }) => category !== "ABSENCE" || students.every(({ absenceCount }) => /^([1-9]\d?|1\d\d|200)$/.test(absenceCount)), {
    path: ["students"], message: "กรอกจำนวนครั้งที่ขาดของทุกคน 1–200",
  })
  .transform(({ students, courseCode, practiceSite, ...report }) => ({
    ...report,
    students: students.map(({ studentId, absenceCount }) => report.category === "ABSENCE" ? { studentId, absenceCount: Number(absenceCount) } : { studentId }),
    ...(courseCode ? { courseCode } : {}),
    ...(report.type === "PRACTICE" && practiceSite ? { practiceSite } : {}),
  }));
