import type { TalkProgress } from "@/lib/advisor-follow-up";
import type { CrisisContactSummary } from "@/lib/crisis-contact";
import type { CareLevel } from "@/lib/care-level";
export type StudentRiskLevel = "high" | "medium" | "normal" | "none";
export type ReferralTarget = "STUDENT_DEVELOPMENT" | "COUNSELING_CENTER";
export type ReferralStatus = "PENDING" | "ACCEPTED" | "CLOSED";
export type ConsultationRequestStatus =
  | "PENDING"
  | "ACCEPTED"
  | "SCHEDULED"
  | "AWAITING_OUTCOME"
  | "CANCEL_REQUESTED"
  | "CLOSED"
  | "CANCELLED";

export type RiskMeta = {
  label: string;
  badgeClassName: string;
  dotClassName: string;
};

export type WellnessSignalItem = {
  code: string;
  labelTh: string;
  shortLabelTh: string;
  occurrenceCount: number;
  firstDetectedAt: string;
  lastDetectedAt: string;
  resolvedAt?: string | null;
};

/** เคสที่ยังไม่ปิดซึ่งคนอื่นเป็นผู้ส่ง หรือนักศึกษาขอนัดเอง */
export type OtherActiveReferral = {
  id: string;
  target: ReferralTarget;
  status: ReferralStatus;
  /** null = นักศึกษาขอนัดเอง ไม่มีเหตุผลให้อาจารย์เห็น */
  senderName: string | null;
  /** เคสโรงพยาบาลที่ยังติดตามอยู่ ส่งต่อใหม่ได้ */
  canReferAgain?: boolean;
};

export type AdvisorStudent = {
  id: string;
  studentId: string | null;
  name: string;
  year: string;
  section?: string | null;
  email?: string | null;
  phone?: string | null;
  guardianPhone?: string | null;
  riskLevel: StudentRiskLevel;
  lastAssessment: string | null;
  careRecordCount: number;
  behaviorRecordCount: number;
  image: string;
  latestScore: number | null;
  latestInstrument: string | null;
  wellnessSignals?: WellnessSignalItem[];
  hasCrisisWellnessSignal?: boolean;
  crisisContact?: CrisisContactSummary | null;
  otherActiveReferrals?: OtherActiveReferral[];
  openLearningIssueCount?: number;
  /** วันติดตามครั้งต่อไปที่ตั้งไว้ตอนบันทึกการพูดคุย */
  nextFollowUpDueAt?: string | null;
  lastTalkedAt?: string | null;
  lastProgress?: TalkProgress | null;
  /** ผู้เชี่ยวชาญจบการดูแลแล้ว และยังไม่มีใครคุยต่อ */
  careHandover?: { endedAt: string; message: string | null } | null;
};

export type ReferralRoadmapStep = {
  key: string;
  label: string;
  at: string;
  actorName?: string;
  detail?: string;
  kind?: "sent" | "accepted" | "care" | "closed";
};

export type AdvisorReferralItem = {
  id: string;
  studentId: string;
  studentName: string;
  studentCode: string | null;
  year: string;
  target: ReferralTarget;
  reason: string;
  isUrgent: boolean;
  status: ReferralStatus;
  hospitalReferredAt?: string | null;
  /** สิ่งที่ผู้รับเคสฝากให้ทำต่อหลังปิดเคส */
  closingMessage?: string | null;
  /** ผลหลังส่งโรงพยาบาล ว่าง = ผู้เชี่ยวชาญยังไม่บันทึก */
  hospitalOutcome?: string | null;
  /** ผู้เชี่ยวชาญยังต้องติดตามผลจากโรงพยาบาลต่อ */
  hospitalOpen?: boolean;
  createdAt: string;
  updatedAt: string;
  currentOwnerName: string | null;
  currentOwnerAssignedAt: string | null;
  careLevel?: CareLevel | null;
  followUpDueAt?: string | null;
  careSessionCount: number;
  latestCareSessionAt: string | null;
  roadmap?: ReferralRoadmapStep[];
};

export type ConsultationScheduleOfferItem = {
  id: string;
  proposedAt: string;
  location: string;
  note: string | null;
  status: "PENDING" | "ACCEPTED" | "SUPERSEDED" | "CANCELLED";
  createdAt: string;
  proposedById: string;
  proposedByName: string;
  proposedByRole: "ADVISOR" | "STUDENT";
  waitingOn: "ADVISOR" | "STUDENT" | null;
};

export type ConsultationTab = "awaiting" | "pending" | "scheduled" | "closed";

export type AdvisorConsultationRequestItem = {
  id: string;
  teacherKind?: "ADVISOR" | "INSTRUCTOR" | null;
  studentId: string;
  studentName: string;
  studentCode: string | null;
  year: string;
  topic: string;
  preferredChannel: string;
  preferredChannelLabel: string;
  note: string | null;
  status: ConsultationRequestStatus;
  advisorNote: string | null;
  scheduledAt: string | null;
  scheduleLocation: string | null;
  acceptedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  alertId: string | null;
  latestPendingOffer?: ConsultationScheduleOfferItem | null;
  scheduleOffers?: ConsultationScheduleOfferItem[];
};

export type AdvisorAlertItem = {
  id: string;
  type: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  title: string;
  message: string;
  status: "OPEN" | "ACKNOWLEDGED" | "CLOSED";
  sourceType: string | null;
  sourceId: string | null;
  /** นิสิตที่เกี่ยวข้อง — ใช้เปิดประวัติ/ส่งต่อจากคิวแจ้งเตือน */
  studentId: string | null;
  createdAt: string;
  closedAt: string | null;
  resolutionNote: string | null;
  reporterName: string | null;
};

/** แชท AI พบข้อความอันตรายของนักศึกษาในความดูแล */
export const isCrisisSignal = (alert: Pick<AdvisorAlertItem, "type" | "sourceType" | "priority">): boolean =>
  alert.type === "ADVISOR_FOLLOW_UP" && alert.sourceType === "StudentWellnessTrend" && alert.priority === "CRITICAL";

export type AdvisorHistoryItem = {
  id: string;
  kind: "CARE" | "REFERRAL" | "BEHAVIOR" | "CONSULTATION" | "LEARNING";
  date: string;
  type: string;
  topic: string;
  action: string;
  outcome: string | null;
  actorName: string;
  isUrgent: boolean;
};
