export type StudentUpdate = {
  id: string;
  title: string;
  message: string;
  sourceType: string | null;
  createdAt: string;
};

const linkBySource = new Map([
  ["ConsultationRequest", "/student/advisor"],
  ["CaseReferral", "/student/advisor"],
  ["LearningIssue", "/student#learning-plan"],
  ["CarePlan", "/student#care-plan"],
  ["PrivacyRequest", "/student/profile"],
  ["MentalHealthAppointment", "/student/advisor#upcoming-appointments"],
  ["StudentMeeting", "/student#appointments"],
]);

/** ลิงก์ปลายทางจากรายการที่อนุญาตเท่านั้น แหล่งที่ไม่รู้จักไม่มีลิงก์ */
export const getStudentUpdateHref = (sourceType: string | null): string | null =>
  (sourceType && linkBySource.get(sourceType)) || null;

/** ป้ายจำนวนบนเมนู จำกัดความกว้างที่ 9+ */
export const getUnreadBadgeLabel = (count: number): string | null =>
  count <= 0 ? null : count > 9 ? "9+" : String(count);
