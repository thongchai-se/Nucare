import type { CrisisContactSummary } from "@/lib/crisis-contact";
import type { CareLevel } from "@/lib/care-level";
import type { StudentRequestChannel } from "@/lib/student-dashboard";

export type MentalHealthCareSession = {
  id: string;
  sessionDate: string;
  summary: string;
  interventionPlan: string;
  providerName: string;
  createdAt: string;
};

export type MentalHealthReferral = {
  id: string;
  status: "PENDING" | "ACCEPTED" | "CLOSED";
  reason: string;
  isUrgent: boolean;
  createdAt: string;
  updatedAt: string;
  advisorName: string;
  openedBySelf?: boolean;
  currentOwnerName: string | null;
  currentOwnerAssignedAt: string | null;
  careSessionCount: number;
  latestCareSessionAt: string | null;
  recentCareSessions?: MentalHealthCareSession[];
  student: {
    id: string;
    studentId: string | null;
    name: string;
    year: string;
    riskLevel: "high" | "medium" | "normal" | "none";
    latestAssessment: {
      totalScore: number | null;
      instrument: string;
      assessedAt: string;
    } | null;
  };
};

export type MentalHealthAlert = {
  id: string;
  type: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  title: string;
  message: string;
  sourceId?: string | null;
  status: "OPEN" | "ACKNOWLEDGED" | "CLOSED";
  createdAt: string;
};

/** นักศึกษาที่แชท AI พบข้อความอันตราย ต้องติดต่อโดยเร็ว */
export type CrisisSignal = {
  id: string;
  createdAt: string;
  student: { id: string; name: string; studentId: string | null; year: number | string | null; phone: string | null; guardianPhone: string | null; email: string };
  occurrenceCount: number;
  lastDetectedAt: string;
  contact: CrisisContactSummary | null;
  hasOpenCase: boolean;
  caseOwnerName: string | null;
  acknowledgedBy: string[];
};

export type MentalHealthEmergencyCase = {
  id: string;
  summary: string | null;
  detailRestricted: boolean;
  /** เบอร์ติดต่อที่เซิร์ฟเวอร์ส่งให้เฉพาะผู้รับเรื่อง */
  contact?: { phone: string | null; guardianPhone: string | null; email: string | null } | null;
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED";
  openedAt: string;
  student: {
    id: string;
    name: string;
    studentId: string | null;
    year: string;
  };
};

export type MentalHealthScheduleOffer = {
  id: string;
  referralId: string;
  proposedAt: string;
  location: string;
  note: string | null;
  status: string;
  createdAt: string;
  proposedById: string;
  proposedByName: string;
  proposedByRole: "MENTAL_HEALTH" | "STUDENT";
  waitingOn: "MENTAL_HEALTH" | "STUDENT" | null;
};

export type MentalHealthCase = {
  referralId: string;
  studentId: string;
  name: string;
  maskedStudentId: string;
  year: string;
  riskLevel: "high" | "medium" | "normal" | "none";
  advisorName: string;
  openedBySelf?: boolean;
  reason: string;
  preferredChannel?: StudentRequestChannel | null;
  openedToTeamAt?: string | null;
  isUrgent: boolean;
  status: "PENDING" | "ACCEPTED" | "CLOSED";
  careLevel?: CareLevel | null;
  followUpDays?: number | null;
  followUpDueAt?: string | null;
  createdAt: string;
  lastUpdatedAt: string;
  currentOwnerName: string | null;
  currentOwnerAssignedAt: string | null;
  careSessionCount: number;
  latestCareSessionAt: string | null;
  recentCareSessions: MentalHealthCareSession[];
  latestAssessment: MentalHealthReferral["student"]["latestAssessment"];
  latestPendingScheduleOffer?: MentalHealthScheduleOffer | null;
};

/** ข้อมูลขั้นต่ำของเคสที่คนอื่นในทีมดูแล */
export type TeamCase = {
  referralId: string;
  stage: "CARE" | "HOSPITAL";
  studentName: string;
  studentCode: string | null;
  year: string;
  ownerId: string | null;
  ownerName: string | null;
  ownerAvailable: boolean;
  lastActivityAt: string;
  careLevel: CareLevel | null;
  followUpDueAt: string | null;
};

export type HospitalOutcome = "ARRIVED" | "NOT_ARRIVED" | "UNREACHABLE" | "STOPPED";

export type HospitalFollowUp = {
  referralId: string;
  studentName: string;
  studentCode: string | null;
  year: string;
  phone: string | null;
  guardianPhone: string | null;
  hospitalReferredAt: string;
  latest: string | null;
  /** ไปถึงโรงพยาบาลแล้ว เหลือการติดตามทุก 7 วันตาม dueAt */
  arrived: boolean;
  dueAt: string | null;
  note: string | null;
};

export type MentalHealthAppointmentStatus = "SCHEDULED" | "AWAITING_OUTCOME" | "COMPLETED" | "CANCELLED" | "NO_SHOW";

export type MentalHealthAppointmentOutcome = Exclude<MentalHealthAppointmentStatus, "SCHEDULED" | "AWAITING_OUTCOME">;

export type MentalHealthAppointment = {
  id: string;
  referralId?: string | null;
  studentId: string;
  studentName: string;
  date: string;
  time: string;
  location: string;
  note: string;
  status: MentalHealthAppointmentStatus;
  providerName?: string;
};

export type RiskClasses = {
  /** พื้นทึบ + ตัวอักษรขาว — ใช้เป็น pill เท่านั้น */
  badge: string;
  chip: string;
  /** สีตัวอักษรบนพื้นอ่อน (≥4.5:1) — ห้ามใช้ text จาก badge */
  text: string;
  label: string;
};
