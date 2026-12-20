/**
 * นิสิตที่ถือว่า “ค้างประเมิน” สำหรับงานพัฒนานิสิต
 * — มี assignment ของคลื่น OPEN ที่ยังไม่ทำ (completedAt เป็น null) เท่านั้น
 */
export function isStudentDevelopmentPendingAssessment(student: {
  surveyAssignments: ReadonlyArray<unknown>;
  surveyResponses: ReadonlyArray<unknown>;
  studentAssessments: ReadonlyArray<unknown>;
}): boolean {
  return student.surveyAssignments.length > 0;
}

/**
 * ความคืบหน้าของรอบที่เปิดรับอยู่ นับเฉพาะคนที่ได้รับแบบประเมินของรอบนั้น
 * คนที่ไม่อยู่ในกลุ่มเป้าหมายแยกไว้ต่างหาก ไม่นับว่าทำแล้ว
 */
export function summarizeScreeningProgress(input: {
  activeStudents: number;
  assigned: number;
  pending: number;
  hasOpenWave: boolean;
}) {
  const totalTarget = input.hasOpenWave ? input.assigned : 0;
  const pending = Math.min(input.pending, totalTarget);
  const completed = totalTarget - pending;
  return {
    totalTarget,
    completed,
    pending,
    // ปัดลงเพื่อไม่ให้ขึ้น 100% ขณะที่ยังมีคนค้าง
    percentage: totalTarget === 0 ? 0 : Math.floor((completed / totalTarget) * 100),
    notAssigned: input.hasOpenWave ? Math.max(0, input.activeStudents - totalTarget) : 0,
  };
}

/** หนี HTML ในข้อความแจ้งเตือนอีเมล */
export function escapeHtmlForEmail(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
