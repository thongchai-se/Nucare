"use client";

import { ReferralDialog } from "@/components/referral-dialog";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";

const TARGETS = ["COUNSELING_CENTER", "STUDENT_DEVELOPMENT"] as const;

/** ส่งต่อนักศึกษาที่ขอคุยกับอาจารย์ผู้สอน ซึ่งไม่ได้อยู่ในที่ปรึกษา */
export function ConsultationReferralDialog({ requestId, studentName, studentCode, onClose, onSent }: {
  requestId: string;
  studentName: string;
  studentCode: string | null;
  onClose: () => void;
  onSent: () => void;
}) {
  return (
    <ReferralDialog
      studentName={studentName} studentCode={studentCode ?? ""} targets={TARGETS} openTargets={TARGETS} onClose={onClose}
      onSubmit={async (input) => {
        try {
          await api.post(`/api/advisor/consultation-requests/${encodeURIComponent(requestId)}/referrals`, input);
          onSent();
        } catch (error) {
          return getApiErrorMessage(error, "ส่งต่อไม่สำเร็จ กรุณาลองใหม่");
        }
      }}
    >
      <p className="text-sm text-slate-600">ส่งต่อแล้วคำขอปรึกษานี้จะปิดเอง ยกเว้นมีนัดที่ยังไม่ถึงเวลา</p>
    </ReferralDialog>
  );
}
