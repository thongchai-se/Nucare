import {
  consultationStatusMeta,
  type StudentConsultationRequest,
  type StudentCounselingRequest,
} from "@/lib/student-dashboard";
import { UI_STATUS_ACTIVE, UI_STATUS_NEUTRAL } from "@/lib/ui-classes";

const DEFAULT_HORIZON_MS = 7 * 24 * 60 * 60 * 1000;
const PAST_GRACE_MS = 60 * 60 * 1000;

type TimedAppointment = {
  scheduledAt: string | null | undefined;
};

/** นัดที่ยืนยันแล้วและอยู่ภายใน horizon (ค่าเริ่ม 7 วัน) — ไม่รวมที่เลยไปแล้วเกิน 1 ชม. */
export function isUpcomingScheduledAt(
  scheduledAt: string | null | undefined,
  now = new Date(),
  horizonMs = DEFAULT_HORIZON_MS
): boolean {
  if (!scheduledAt) return false;
  const at = new Date(scheduledAt).getTime();
  if (Number.isNaN(at)) return false;
  const start = now.getTime() - PAST_GRACE_MS;
  const end = now.getTime() + horizonMs;
  return at >= start && at <= end;
}

/** คำขอนัดที่ยืนยันแล้วและใกล้ถึง */
export function isUpcomingStudentConsultation(
  request: Pick<StudentConsultationRequest, "status" | "scheduledAt">,
  now = new Date(),
  horizonMs = DEFAULT_HORIZON_MS
): boolean {
  if (request.status !== "SCHEDULED") return false;
  return isUpcomingScheduledAt(request.scheduledAt, now, horizonMs);
}

/** มีข้อเสนอที่รอให้นิสิตยอมรับหรือขอเปลี่ยน */
export function isAwaitingStudentResponse(
  request: Pick<StudentConsultationRequest, "latestPendingOffer">
): boolean {
  return request.latestPendingOffer?.waitingOn === "STUDENT";
}

/** มีข้อเสนอใหม่ระหว่างเจรจา และประวัติระบุว่าเคยยืนยันนัดนี้แล้ว */
export function isConsultationRescheduling(
  request: Pick<StudentConsultationRequest, "status" | "scheduledAt" | "latestPendingOffer" | "scheduleOffers">
): boolean {
  return request.status === "ACCEPTED" && !request.scheduledAt && Boolean(request.latestPendingOffer) &&
    (request.scheduleOffers?.some(({ status }) => status === "ACCEPTED") ?? false);
}

/** รายการที่นิสิตต้องตอบ — เรียงข้อเสนอใหม่ก่อน O(n log n) */
export function listAwaitingStudentResponses(
  requests: StudentConsultationRequest[]
): StudentConsultationRequest[] {
  return requests
    .filter((request) => isAwaitingStudentResponse(request))
    .sort((left, right) => {
      const leftAt = left.latestPendingOffer?.createdAt ?? left.updatedAt;
      const rightAt = right.latestPendingOffer?.createdAt ?? right.updatedAt;
      return new Date(rightAt).getTime() - new Date(leftAt).getTime();
    });
}

/** นัดปรึกษาใกล้ถึง เรียงวันเวลานัด O(n log n) */
export function listUpcomingConsultations(
  requests: StudentConsultationRequest[],
  now = new Date(),
  horizonMs = DEFAULT_HORIZON_MS
): StudentConsultationRequest[] {
  return requests
    .filter((request) => isUpcomingStudentConsultation(request, now, horizonMs))
    .sort((left, right) => {
      const leftTime = left.scheduledAt ? new Date(left.scheduledAt).getTime() : Number.POSITIVE_INFINITY;
      const rightTime = right.scheduledAt ? new Date(right.scheduledAt).getTime() : Number.POSITIVE_INFINITY;
      return leftTime - rightTime;
    });
}

/** นัดสุขภาพจิตใกล้ถึง เรียงวันเวลา O(n log n) */
export function listUpcomingTimedAppointments<T extends TimedAppointment>(
  appointments: T[],
  now = new Date(),
  horizonMs = DEFAULT_HORIZON_MS
): T[] {
  return appointments
    .filter((item) => isUpcomingScheduledAt(item.scheduledAt, now, horizonMs))
    .sort((left, right) => {
      const leftTime = left.scheduledAt ? new Date(left.scheduledAt).getTime() : Number.POSITIVE_INFINITY;
      const rightTime = right.scheduledAt ? new Date(right.scheduledAt).getTime() : Number.POSITIVE_INFINITY;
      return leftTime - rightTime;
    });
}

export type StudentActionCounts = {
  awaitingStudent: number;
  waitingAdvisor: number;
  upcoming: number;
};

/**
 * นับงานที่สื่อความหมายบน dashboard นิสิต
 * — ต้องตอบ / รออาจารย์ / นัดใกล้ถึง (ไม่นับทุกสถานะที่ไม่ปิด)
 */
export function countStudentActionQueue(
  requests: StudentConsultationRequest[],
  now = new Date()
): StudentActionCounts {
  let awaitingStudent = 0;
  let waitingAdvisor = 0;
  let upcoming = 0;

  for (const request of requests) {
    if (isAwaitingStudentResponse(request)) {
      awaitingStudent += 1;
    } else if (request.status === "PENDING") {
      waitingAdvisor += 1;
    } else if (
      request.status === "ACCEPTED" &&
      (request.latestPendingOffer?.waitingOn === "ADVISOR" || !request.latestPendingOffer)
    ) {
      waitingAdvisor += 1;
    }

    if (isUpcomingStudentConsultation(request, now)) {
      upcoming += 1;
    }
  }

  return { awaitingStudent, waitingAdvisor, upcoming };
}

/** สถานที่นัด — ใช้ scheduleLocation ก่อน แล้วค่อยช่องทางที่สะดวก */
export function resolveAppointmentLocation(
  request: Pick<
    StudentConsultationRequest,
    "scheduleLocation" | "preferredChannelLabel" | "preferredChannel"
  >
): string {
  const location = request.scheduleLocation?.trim();
  if (location) return location;
  const label = request.preferredChannelLabel?.trim() || "";
  if (request.preferredChannel === "IN_PERSON" || label === "พบตัว / ที่คณะ" || label === "พบที่คณะ") {
    return "ออนไซต์";
  }
  if (request.preferredChannel === "ONLINE") {
    return "ออนไลน์";
  }
  return label;
}

/** เปิดลิงก์ประชุมที่เป็น HTTPS และไม่มีชื่อผู้ใช้หรือรหัสผ่านใน URL */
export function getAppointmentMeetingUrl(location: string | null | undefined): string | null {
  const value = location?.trim();
  if (!value || !/^https:\/\//i.test(value) || /\s/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}

/**
 * ซ่อน marker ชุด demo จากข้อความที่โชว์ให้นิสิต
 * — ไม่แก้ข้อมูลต้นทางใน DB
 */
export function sanitizeStudentFacingNote(note: string | null | undefined): string | null {
  if (!note) return null;
  const cleaned = note
    .split("\n")
    .map((line) => {
      // บรรทัด DEMO-APPT ทั้งบรรทัดซ่อน — ไม่โชว์ข้อความทดสอบนัด
      if (/\[DEMO-APPT\]/i.test(line)) {
        return "";
      }
      return line
        .replace(/^\s*\[(?:WALKTHROUGH|MH-DEMO|DEMO|DEMO-APPT|FULL-SEED|HISTORY-BULK)\]\s*/i, "")
        .replace(/\s*\[(?:WALKTHROUGH|MH-DEMO|DEMO|DEMO-APPT|FULL-SEED|HISTORY-BULK)\]\s*/gi, " ")
        .replace(/\s*\((?:peer|advisor\.peer|mh\.test|student\.test|walkthrough|demo)\)\s*/gi, " ")
        .replace(/\s{2,}/g, " ")
        .trim();
    })
    .filter(Boolean)
    .join("\n")
    .trim();
  return cleaned || null;
}

/** จำนวนรายการที่โชว์ก่อนกด «แสดงเพิ่ม» บนรายการยาว */
export const STUDENT_LIST_PREVIEW_LIMIT = 5;

/** นัดใกล้ถึงบนหน้าหลัก — ไม่ให้เลื่อนยาว */
export const STUDENT_HOME_UPCOMING_LIMIT = 3;

export type StudentMentalHealthAppointmentPreview = {
  id: string;
  scheduledAt: string;
  location: string | null;
  providerName: string;
};

export type UpcomingAppointmentPreviewItem =
  | { kind: "mh"; appointment: StudentMentalHealthAppointmentPreview }
  | { kind: "consult"; request: StudentConsultationRequest };

/**
 * รวมนัดที่ปรึกษา + นัดผู้เชี่ยวชาญ เรียงวันเวลาแล้วตัดตาม limit
 * — หน้าแรกกับหน้าที่ปรึกษาต้องใช้ชุดเดียวกัน
 */
export function buildUpcomingAppointmentPreview(
  consultations: StudentConsultationRequest[],
  mentalHealth: StudentMentalHealthAppointmentPreview[],
  now = new Date(),
  limit = STUDENT_HOME_UPCOMING_LIMIT
): { items: UpcomingAppointmentPreviewItem[]; total: number } {
  const upcomingConsultations = listUpcomingConsultations(consultations, now);
  const upcomingMentalHealth = listUpcomingTimedAppointments(mentalHealth, now);
  const merged = [
    ...upcomingMentalHealth.map((appointment) => ({
      kind: "mh" as const,
      appointment,
      at: new Date(appointment.scheduledAt).getTime(),
    })),
    ...upcomingConsultations.map((request) => ({
      kind: "consult" as const,
      request,
      at: request.scheduledAt ? new Date(request.scheduledAt).getTime() : Number.POSITIVE_INFINITY,
    })),
  ].sort((left, right) => left.at - right.at);

  return {
    total: merged.length,
    items: merged.slice(0, limit).map(({ at: _at, ...item }) => item),
  };
}

/**
 * นับงาน actionable บนแดชบอร์ดนิสิต รวมนัดผู้เชี่ยวชาญใกล้ถึง
 */
export function countStudentDashboardActions(
  requests: StudentConsultationRequest[],
  mentalHealth: TimedAppointment[] = [],
  now = new Date()
): StudentActionCounts {
  const base = countStudentActionQueue(requests, now);
  const mhUpcoming = listUpcomingTimedAppointments(mentalHealth, now).length;
  return {
    ...base,
    upcoming: base.upcoming + mhUpcoming,
  };
}

/** มีคำขอเปิดอยู่หรือไม่ (PENDING|ACCEPTED|SCHEDULED) */
export function hasOpenStudentConsultation(
  requests: Array<{ status: string }>
): boolean {
  return requests.some(
    (request) =>
      request.status === "PENDING" ||
      request.status === "ACCEPTED" ||
      request.status === "SCHEDULED"
  );
}

export type StudentHomePendingRequest = {
  kind: "advisor" | "specialist";
  recipientName: string;
  summaryText: string;
  statusLabel: string;
  badgeClassName: string;
};

/** ข้อความของเรื่องถึงผู้เชี่ยวชาญ แยกที่นักศึกษาขอเองจากที่บุคลากรส่งให้ เพื่อไม่ให้นักศึกษาเข้าใจว่าตนเป็นผู้ขอ */
export function counselingRequestText(
  { status, provider, openedToTeamAt, sentBy }: Pick<StudentCounselingRequest, "status" | "provider" | "openedToTeamAt" | "sentBy">,
): { title: string; summary: string; status: string } {
  const providerName = provider?.name.trim() || "";
  const accepted = status === "ACCEPTED";
  if (sentBy) {
    const selfOpened = sentBy.id === provider?.id;
    return {
      title: "การดูแลจากผู้เชี่ยวชาญ",
      summary: selfOpened ? `${providerName} ดูแลคุณอยู่` : `${sentBy.name.trim()} ส่งเรื่องให้ทีมสุขภาพจิตช่วยดูแลคุณ`,
      status: accepted ? "ผู้เชี่ยวชาญรับดูแลแล้ว" : "รอผู้เชี่ยวชาญรับดูแล",
    };
  }
  return {
    title: "คำขอปรึกษาสุขภาพจิต",
    summary: providerName ? `ส่งคำขอถึง ${providerName} แล้ว` : "ส่งคำขอถึงทีมสุขภาพจิตแล้ว",
    status: accepted ? "ผู้เชี่ยวชาญรับคำขอแล้ว" : openedToTeamAt ? "เปิดให้ทีมรับแล้ว" : "รอผู้เชี่ยวชาญตอบรับ",
  };
}

/**
 * คืนคำขอปรึกษาที่ยังเปิดอยู่และยังไม่มีนัดหมายยืนยัน สำหรับแสดงบนหน้าแรกของนักศึกษา
 * ใช้ป้ายสถานะชุดเดียวกับหน้า /student/advisor และคืน null เมื่อมีนัดยืนยันแล้วหรือไม่มีคำขอค้าง
 */
export function resolveStudentHomePendingRequest(input: {
  consultationRequests?: readonly Pick<
    StudentConsultationRequest,
    "status" | "scheduledAt" | "teacher"
  >[];
  openCounselingReferral?: Pick<
    StudentCounselingRequest,
    "status" | "provider" | "openedToTeamAt" | "sentBy"
  > | null;
  mentalHealthAppointments?: readonly Pick<
    StudentMentalHealthAppointmentPreview,
    "id" | "scheduledAt"
  >[];
}): StudentHomePendingRequest | null {
  const unconfirmedAdvisorRequest = input.consultationRequests?.find(
    (request) =>
      (request.status === "PENDING" || request.status === "ACCEPTED") &&
      !request.scheduledAt
  );
  if (unconfirmedAdvisorRequest) {
    const recipientName = unconfirmedAdvisorRequest.teacher.name.trim();
    const accepted = unconfirmedAdvisorRequest.status === "ACCEPTED";
    return {
      kind: "advisor",
      recipientName,
      summaryText: recipientName ? `ส่งคำขอถึง ${recipientName} แล้ว` : "ส่งคำขอปรึกษาแล้ว",
      statusLabel: accepted
        ? consultationStatusMeta.ACCEPTED.label
        : consultationStatusMeta.PENDING.label,
      badgeClassName: accepted ? UI_STATUS_ACTIVE : UI_STATUS_NEUTRAL,
    };
  }

  const referral = input.openCounselingReferral;
  const hasConfirmedSpecialistAppointment = (input.mentalHealthAppointments?.length ?? 0) > 0;
  if (
    referral &&
    (referral.status === "PENDING" || referral.status === "ACCEPTED") &&
    !hasConfirmedSpecialistAppointment
  ) {
    const providerName = referral.provider?.name.trim() || "";
    const accepted = referral.status === "ACCEPTED";
    const { summary, status } = counselingRequestText(referral);
    return {
      kind: "specialist",
      recipientName: providerName || "ทีมสุขภาพจิต",
      summaryText: summary,
      statusLabel: status,
      badgeClassName: accepted ? UI_STATUS_ACTIVE : UI_STATUS_NEUTRAL,
    };
  }

  return null;
}
