import { ConsultationRequestStatus } from "@prisma/client";

/** เฉพาะสถานะที่กั้นการส่งคำขอใหม่ของนิสิต */
export const ACTIVE_CONSULTATION_STATUSES: ConsultationRequestStatus[] = [
  ConsultationRequestStatus.PENDING,
  ConsultationRequestStatus.ACCEPTED,
  ConsultationRequestStatus.SCHEDULED,
];

/** ตรวจว่าสถานะนี้ถือว่าคำขอยังเปิดอยู่ */
export function isActiveConsultationStatus(status: ConsultationRequestStatus): boolean {
  return ACTIVE_CONSULTATION_STATUSES.includes(status);
}

/** ข้อความเมื่อนิสิตมีคำขอเปิดอยู่แล้ว */
export function activeConsultationConflictMessage(status: ConsultationRequestStatus): string {
  if (status === ConsultationRequestStatus.SCHEDULED) {
    return "คุณมีนัดปรึกษาที่ยืนยันแล้วอยู่ กรุณาดำเนินการนัดนั้นให้เสร็จหรือยกเลิกนัดก่อนส่งคำขอใหม่";
  }
  if (status === ConsultationRequestStatus.ACCEPTED) {
    return "คุณมีคำขอที่อาจารย์รับแล้วและกำลังประสานนัดอยู่ หากต้องการส่งคำขอใหม่ ให้ยกเลิกคำขอเดิมก่อน";
  }
  return "คุณมีคำขอปรึกษาที่รออาจารย์รับอยู่แล้ว หากต้องการส่งคำขอใหม่ ให้ยกเลิกคำขอเดิมก่อน";
}
