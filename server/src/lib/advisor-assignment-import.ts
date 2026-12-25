import { Role } from "@prisma/client";
import { z } from "zod";
import { stripKnownNamePrefix } from "./name-prefix";
import { hasAssignedRole } from "./roles";

export const ADVISOR_ASSIGNMENT_MAX_ROWS = 5000;

const STUDENT_ID_WITH_DASH = /^\d{9}-\d$/;
const STUDENT_ID_DIGITS = /^\d{10}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const advisorAssignmentImportSchema = z
  .object({
    dryRun: z.boolean(),
    rows: z
      .array(
        z
          .object({
            // ช่องว่างผ่านได้ เพื่อให้ planAdvisorAssignments แจ้งเป็นรายแถว
            studentId: z.string().trim().max(20),
            advisorEmail: z.string().trim().max(320).optional(),
            advisorName: z.string().trim().max(200).optional(),
            sourceRow: z.number().int().min(1).max(1_000_000).optional(),
          })
          .strict()
      )
      .min(1)
      .max(ADVISOR_ASSIGNMENT_MAX_ROWS),
  })
  .strict();

export type AdvisorAssignmentImportInput = z.infer<typeof advisorAssignmentImportSchema>;

/** รับรหัสนักศึกษาแบบ 663380696-6 หรือ 6633806966 แล้วคืนรูปแบบมีขีด — ไม่ผ่านคืน null */
export const normalizeAssignmentStudentId = (raw: string): string | null => {
  const compact = raw.replace(/\s+/g, "");
  if (STUDENT_ID_WITH_DASH.test(compact)) return compact;
  if (STUDENT_ID_DIGITS.test(compact)) return `${compact.slice(0, 9)}-${compact.slice(9)}`;
  return null;
};

export type AssignmentStudent = { id: string; studentId: string; name: string };
export type AssignmentAdvisor = { id: string; email: string; name: string; role: Role; additionalRoles: Role[] };
export type ActiveAssignment = { studentUserId: string; advisorUserId: string; advisorName: string };

export type AssignmentStatus = "create" | "change" | "unchanged";

export type PlannedAssignment = {
  studentUserId: string;
  advisorUserId: string;
  studentId: string;
  studentName: string;
  advisorEmail: string;
  advisorName: string;
  previousAdvisorName: string | null;
  status: AssignmentStatus;
};

export type AssignmentImportError = {
  index: number;
  sourceRow?: number;
  field: "studentId" | "advisorEmail" | "advisorName";
  message: string;
};

export type AdvisorAssignmentPlan = {
  pairs: PlannedAssignment[];
  errors: AssignmentImportError[];
  summary: { create: number; change: number; unchanged: number };
  advisors: Array<{ email: string; name: string; studentCount: number }>;
};

/** ชื่ออาจารย์ที่ตัดคำนำหน้าและช่องว่างแล้ว ใช้เทียบชื่อในไฟล์กับชื่อในระบบ */
const advisorNameKey = (name: string) => stripKnownNamePrefix(name).replace(/\s+/g, "").toLowerCase();

const isAdvisor = (user: AssignmentAdvisor) =>
  hasAssignedRole({ role: user.role, additionalRoles: user.additionalRoles }, Role.ADVISOR);

/**
 * วางแผนจับคู่นักศึกษากับอาจารย์ที่ปรึกษา (ไม่แตะฐานข้อมูล)
 * — ทั้งนักศึกษาและอาจารย์ต้องมีบัญชีอยู่แล้ว (นำเข้าในขั้นที่ 1 และ 2 ก่อน)
 * — อาจารย์ต้องมีบทบาท ADVISOR (รวม INSTRUCTOR เดิม)
 * — หาอาจารย์จากอีเมลก่อน ถ้าไม่มีอีเมลจึงใช้ชื่อ ชื่อที่ตรงมากกว่า 1 บัญชีเป็นข้อผิดพลาด ไม่เดาให้
 * — แถวซ้ำที่ชี้อาจารย์คนเดิมถูกข้าม แถวซ้ำที่ชี้คนละคนเป็นข้อผิดพลาด
 * — คู่ที่เหมือนเดิมเป็น unchanged ไม่ต้องเขียนใหม่
 */
export const planAdvisorAssignments = (
  rows: AdvisorAssignmentImportInput["rows"],
  students: readonly AssignmentStudent[],
  advisors: readonly AssignmentAdvisor[],
  activeAssignments: readonly ActiveAssignment[]
): AdvisorAssignmentPlan => {
  const studentById = new Map(students.map((student) => [student.studentId, student]));
  const advisorByEmail = new Map(advisors.map((advisor) => [advisor.email.toLowerCase(), advisor]));
  const advisorsByName = new Map<string, AssignmentAdvisor[]>();
  for (const advisor of advisors.filter(isAdvisor)) {
    const key = advisorNameKey(advisor.name);
    advisorsByName.set(key, [...(advisorsByName.get(key) ?? []), advisor]);
  }
  const activeByStudent = new Map(activeAssignments.map((item) => [item.studentUserId, item]));

  const pairs: PlannedAssignment[] = [];
  const errors: AssignmentImportError[] = [];
  const chosenAdvisorByStudent = new Map<string, string>();

  rows.forEach((row, index) => {
    const fail = (field: AssignmentImportError["field"], message: string) =>
      errors.push({ index, sourceRow: row.sourceRow, field, message });

    const studentId = normalizeAssignmentStudentId(row.studentId);
    const email = (row.advisorEmail ?? "").trim().toLowerCase();
    const advisorName = (row.advisorName ?? "").trim();

    if (!studentId) return fail("studentId", "รหัสนักศึกษาต้องเป็นรูปแบบ 663380696-6");
    if (!email && !advisorName) return fail("advisorName", "ไม่มีชื่อหรืออีเมลอาจารย์");
    if (email && !EMAIL_PATTERN.test(email)) return fail("advisorEmail", "อีเมลอาจารย์ไม่ถูกต้อง");

    const sameName = email ? [] : (advisorsByName.get(advisorNameKey(advisorName)) ?? []);
    if (sameName.length > 1) {
      return fail("advisorName", `มีอาจารย์ชื่อ ${advisorName} มากกว่า 1 บัญชี ให้ใส่อีเมลอาจารย์แทน`);
    }
    const advisor = email ? advisorByEmail.get(email) : sameName[0];
    const choice = advisor?.id ?? (email || advisorNameKey(advisorName));

    const previousChoice = chosenAdvisorByStudent.get(studentId);
    if (previousChoice !== undefined) {
      if (previousChoice !== choice) {
        fail("studentId", `นักศึกษา ${studentId} ถูกจับคู่กับอาจารย์มากกว่า 1 คนในไฟล์`);
      }
      return;
    }
    chosenAdvisorByStudent.set(studentId, choice);

    const student = studentById.get(studentId);
    if (!student) return fail("studentId", `ไม่พบนักศึกษา ${studentId} ในระบบ นำเข้าในขั้นที่ 2 ก่อน`);

    if (!advisor) {
      return fail(
        email ? "advisorEmail" : "advisorName",
        `ไม่พบอาจารย์ ${email || advisorName} ในระบบ นำเข้าในขั้นที่ 1 ก่อน`
      );
    }
    if (!isAdvisor(advisor)) {
      return fail("advisorEmail", `บัญชี ${email} ไม่มีบทบาทอาจารย์ที่ปรึกษา`);
    }
    const advisorEmail = advisor.email.toLowerCase();

    const active = activeByStudent.get(student.id);
    const status: AssignmentStatus = !active
      ? "create"
      : active.advisorUserId === advisor.id
        ? "unchanged"
        : "change";

    pairs.push({
      studentUserId: student.id,
      advisorUserId: advisor.id,
      studentId,
      studentName: student.name,
      advisorEmail,
      advisorName: advisor.name,
      previousAdvisorName: status === "change" ? (active?.advisorName ?? null) : null,
      status,
    });
  });

  const summary = { create: 0, change: 0, unchanged: 0 };
  const countByAdvisor = new Map<string, { email: string; name: string; studentCount: number }>();
  for (const pair of pairs) {
    summary[pair.status] += 1;
    const entry = countByAdvisor.get(pair.advisorEmail) ?? {
      email: pair.advisorEmail,
      name: pair.advisorName,
      studentCount: 0,
    };
    entry.studentCount += 1;
    countByAdvisor.set(pair.advisorEmail, entry);
  }

  return { pairs, errors, summary, advisors: [...countByAdvisor.values()] };
};
