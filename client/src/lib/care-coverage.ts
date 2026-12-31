/** OKR 08 ร้อยละของนักศึกษาที่มีปัญหาสุขภาพจิตที่ได้รับการดูแล นับเป็นคน */
export type CareCoverage = { students: number; cared: number };

export const CARE_COVERAGE_LABEL = "นักศึกษาที่มีปัญหาสุขภาพจิตที่ได้รับการดูแล";
export const CARE_COVERAGE_NOTE = "มีปัญหา คือผลล่าสุดเสี่ยงปานกลางขึ้นไปหรือมีเคสในช่วงนี้ ได้รับการดูแล คือมีผู้รับเคส บันทึกการพูดคุย หรือพบผู้เชี่ยวชาญหลังพบปัญหา";

/** ไม่มีคนที่มีปัญหาในช่วงนั้น ยังคิดร้อยละไม่ได้ จึงไม่แสดงเป็น 0% หรือ 100% */
export const careCoveragePercent = ({ students, cared }: CareCoverage): string =>
  students === 0 ? "–" : `${(Math.round((cared / students) * 1000) / 10).toLocaleString("th-TH")}%`;

export const careCoverageText = ({ students, cared }: CareCoverage): string =>
  students === 0 ? "ยังไม่มีนักศึกษาที่มีปัญหาในช่วงนี้" : `${cared.toLocaleString("th-TH")} จาก ${students.toLocaleString("th-TH")} คน`;
