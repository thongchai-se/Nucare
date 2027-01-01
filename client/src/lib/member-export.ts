import { localDateInputValue } from "./schedule-datetime";
import type { ReportDocument } from "./report-export";
import { studyYearLabel } from "./period-report";
import { roleLabelMap } from "./roles";
import { formatThaiDate } from "./student-dashboard";
import type { Role } from "@/types/auth";

export type MemberReport = {
  academicYear: number;
  total: number;
  active: number;
  students: number;
  staff: number;
  newThisMonth: number;
  newThisYear: number;
  byStudyYear: Array<{ studyYear: number | null; total: number; active: number }>;
  byProgram: Array<{ program: string | null; total: number; active: number }>;
  newByMonth: Array<{ month: string; label: string; students: number; staff: number }>;
};

export type ExportedMember = {
  name: string;
  email: string | null;
  studentId: string | null;
  employeeId: string | null;
  studyYear: number | null;
  section: string | null;
  role: string;
  roles?: string[];
  advisorName: string | null;
  status: "active" | "inactive";
  createdAt: string;
};

const statusLabel = (status: ExportedMember["status"]) => (status === "active" ? "ใช้งาน" : "ระงับ");

/** จัดรายชื่อสมาชิกให้พร้อมทำไฟล์ คอลัมน์ตรงกับที่เห็นในหน้าทะเบียน */
export function memberListDocument(directory: "students" | "staff", members: ExportedMember[], now = new Date()): ReportDocument {
  const isStudents = directory === "students";
  const title = isStudents ? "รายชื่อนักศึกษา" : "รายชื่อบุคลากร";
  return {
    title,
    notes: [`${members.length.toLocaleString("th-TH")} คน · ออกรายงาน ${formatThaiDate(now.toISOString())}`],
    filename: `nucare-${directory}-${localDateInputValue(now)}`,
    headerFirst: true,
    tables: [isStudents ? {
      title,
      columns: ["รหัสนักศึกษา", "ชื่อ-นามสกุล", "อีเมล", "ชั้นปี", "เซค", "อาจารย์ที่ปรึกษา", "สถานะ", "วันที่เพิ่มบัญชี"],
      rows: members.map((member) => [
        member.studentId, member.name, member.email, member.studyYear, member.section, member.advisorName,
        statusLabel(member.status), formatThaiDate(member.createdAt),
      ]),
    } : {
      title,
      columns: ["รหัสพนักงาน", "ชื่อ-นามสกุล", "อีเมล", "บทบาท", "สถานะ", "วันที่เพิ่มบัญชี"],
      rows: members.map((member) => [
        member.employeeId, member.name, member.email,
        [...new Set((member.roles?.length ? member.roles : [member.role]).map((role) => roleLabelMap[role as Role] ?? role))].join(", "),
        statusLabel(member.status), formatThaiDate(member.createdAt),
      ]),
    }],
  };
}

/** จัดรายงานจำนวนสมาชิกให้พร้อมทำไฟล์และพิมพ์ */
export function memberReportDocument(report: MemberReport, now = new Date()): ReportDocument {
  return {
    title: "รายงานสมาชิก NU CARE",
    notes: [`ออกรายงาน ${formatThaiDate(now.toISOString())} · สมาชิกใหม่นับจากวันที่เพิ่มบัญชี`],
    filename: `nucare-members-${localDateInputValue(now)}`,
    tables: [
      { title: "สรุปสมาชิก", columns: ["รายการ", "จำนวน (คน)"], rows: [
        ["สมาชิกทั้งหมด", report.total], ["บัญชีที่ใช้งาน", report.active],
        ["นักศึกษา", report.students], ["บุคลากร", report.staff],
        ["สมาชิกใหม่เดือนนี้", report.newThisMonth], [`สมาชิกใหม่ปีการศึกษา ${report.academicYear}`, report.newThisYear],
      ] },
      { title: "นักศึกษาแยกชั้นปี", columns: ["ชั้นปี", "ทั้งหมด (คน)", "ใช้งาน (คน)"],
        rows: report.byStudyYear.map(({ studyYear, total, active }) => [studyYearLabel(studyYear), total, active]) },
      { title: "นักศึกษาแยกหลักสูตร", columns: ["หลักสูตร", "ทั้งหมด (คน)", "ใช้งาน (คน)"],
        rows: report.byProgram.map(({ program, total, active }) => [program ?? "ไม่ระบุหลักสูตร", total, active]) },
      { title: "สมาชิกใหม่แยกเดือน", columns: ["เดือน", "นักศึกษา (คน)", "บุคลากร (คน)"],
        rows: report.newByMonth.map(({ label, students, staff }) => [label, students, staff]) },
    ],
  };
}
