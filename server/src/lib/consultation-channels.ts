import { ConsultationPreferredChannel, ConsultationRequestStatus } from "@prisma/client";

/** ช่องทางที่นิสิตเลือกตอนส่งคำขอ — แค่ออนไลน์หรือออนไซต์ */
export const STUDENT_REQUEST_CHANNELS = [
  ConsultationPreferredChannel.ONLINE,
  ConsultationPreferredChannel.IN_PERSON,
] as const;

export type StudentRequestChannel = (typeof STUDENT_REQUEST_CHANNELS)[number];

const channelLabels: Record<ConsultationPreferredChannel, string> = {
  ONLINE: "ออนไลน์",
  IN_PERSON: "ออนไซต์",
  PHONE: "โทรศัพท์",
  MESSAGE: "ข้อความในระบบ (เดิม)",
};

/** ป้ายช่องทางสำหรับแสดงผล (รองรับค่าเก่าในฐานข้อมูล รวม MESSAGE) */
export function consultationChannelLabel(channel: ConsultationPreferredChannel): string {
  return channelLabels[channel];
}

/** ช่องทางที่เปิดให้นิสิตเลือกตอนสร้างคำขอ */
export function studentRequestChannelOptions(): Record<StudentRequestChannel, string> {
  return {
    ONLINE: channelLabels.ONLINE,
    IN_PERSON: channelLabels.IN_PERSON,
  };
}

/** ตรวจว่าเป็นช่องทางที่นิสิตเลือกได้ตอนสร้างคำขอ */
export function isStudentRequestChannel(value: string): value is StudentRequestChannel {
  return (
    value === ConsultationPreferredChannel.ONLINE ||
    value === ConsultationPreferredChannel.IN_PERSON
  );
}

/** คำใบ้ช่องกรอกสถานที่ตอนอาจารย์นัดหมาย */
export function scheduleLocationPlaceholder(channel: ConsultationPreferredChannel): string {
  if (channel === ConsultationPreferredChannel.ONLINE) {
    return "เช่น Microsoft Teams / Zoom พร้อมลิงก์";
  }
  if (channel === ConsultationPreferredChannel.MESSAGE) {
    // ค่าเก่าในฐานข้อมูล — ไม่เปิดเลือกใหม่แล้ว
    return "เช่น ห้องที่ปรึกษาหรือลิงก์ประชุมออนไลน์";
  }
  return "เช่น ห้องที่ปรึกษาชั้น 2";
}

/** ยกเลิกคำขอก่อนนัดได้ทันที */
export function canStudentCancelConsultation(status: ConsultationRequestStatus): boolean {
  return (
    status === ConsultationRequestStatus.PENDING ||
    status === ConsultationRequestStatus.ACCEPTED
  );
}

/** สถานะนัดที่ผู้ดูแลยังบันทึกผลได้ */
export function canRecordConsultationOutcome(status: ConsultationRequestStatus): boolean {
  return status === ConsultationRequestStatus.SCHEDULED || status === ConsultationRequestStatus.AWAITING_OUTCOME;
}

/** อาจารย์ยกเลิกคำขอหรือนัดที่ยังไม่ได้บันทึกผลได้ */
export function canAdvisorDirectCancelConsultation(status: ConsultationRequestStatus): boolean {
  return canStudentCancelConsultation(status) || canRecordConsultationOutcome(status);
}

/**
 * อาจารย์ปิดเคสหลังคุยจบได้เมื่อมีนัดยืนยันแล้ว
 * — ช่องข้อความในระบบปิดได้ตั้งแต่ ACCEPTED (ไม่บังคับนัด)
 */
export function canAdvisorCloseCompletedConsultation(
  status: ConsultationRequestStatus,
  channel?: ConsultationPreferredChannel
): boolean {
  return canRecordConsultationOutcome(status) ||
    (channel === ConsultationPreferredChannel.MESSAGE && status === ConsultationRequestStatus.ACCEPTED);
}
