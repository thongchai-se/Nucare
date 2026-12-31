import { z } from "zod";
import { MAX_STUDY_YEAR, MIN_STUDY_YEAR } from "./study-year";

export const ADMIN_ACCESS_REQUESTS_URL = "/api/admin/access-requests";

export type AccessRequestStatus = "PENDING" | "APPROVED" | "REJECTED";
export type AccessRequest = {
  id: string;
  status: AccessRequestStatus;
  name: string | null;
  email: string | null;
  studentId: string | null;
  employeeId: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewReason: string | null;
};

/** ไม่มีผู้ดูแลระบบ สิทธิ์นั้นต้องเพิ่มที่หน้าจัดการบุคลากร */
export const ACCESS_ROLES = [
  { value: "STUDENT", label: "นักศึกษา" },
  { value: "ADVISOR", label: "อาจารย์" },
  { value: "MENTAL_HEALTH", label: "ผู้เชี่ยวชาญสุขภาพจิต" },
  { value: "STUDENT_DEVELOPMENT", label: "งานพัฒนานักศึกษา" },
  { value: "EXECUTIVE", label: "ผู้บริหาร" },
] as const;
export type AccessRole = (typeof ACCESS_ROLES)[number]["value"];

const name = z.string().trim().min(2, "กรุณากรอกชื่อ-นามสกุล").max(120, "ชื่อต้องไม่เกิน 120 ตัวอักษร");

/** ข้อมูลที่ส่งไปอนุมัติ ใช้เกณฑ์เดียวกับเซิร์ฟเวอร์ */
export const accessApprovalSchema = z.union([
  z.object({
    role: z.literal("STUDENT"), name,
    studentId: z.string().trim().regex(/^\d{9}-\d$/, "รหัสนักศึกษาต้องเป็นเลข 10 หลัก เช่น 663380595-6"),
    studyYear: z.coerce.number({ error: "กรุณาเลือกชั้นปี" }).int().min(MIN_STUDY_YEAR, "กรุณาเลือกชั้นปี").max(MAX_STUDY_YEAR),
    section: z.string().trim().min(1, "กรุณากรอกเซค").max(50, "เซคต้องไม่เกิน 50 ตัวอักษร"),
  }),
  z.object({ role: z.enum(["ADVISOR", "MENTAL_HEALTH", "STUDENT_DEVELOPMENT", "EXECUTIVE"]), name }),
]);

/** รหัสที่ มข. ยืนยัน แสดงครั้งเดียวเมื่อสองช่องส่งค่าเดียวกัน */
export const accessRequestCode = ({ studentId, employeeId }: Pick<AccessRequest, "studentId" | "employeeId">): string | null =>
  studentId ?? employeeId;

/** เลข 10 หลักคือรหัสนักศึกษา นอกนั้นให้แอดมินเลือกบทบาทเอง */
export function studentIdFromRequest(request: Pick<AccessRequest, "studentId">): string {
  const digits = request.studentId?.replace("-", "") ?? "";
  return /^\d{10}$/.test(digits) ? `${digits.slice(0, 9)}-${digits.slice(9)}` : "";
}
