import { INCOMING_SOURCE_LABEL, incomingSource, incomingSourceText } from "./incoming-alerts";
import { stripSeedMarkers } from "./history-display";

type AlertFields = {
  id: string; type: string; sourceType: string | null; priority: string; status: string;
  studentId: string | null; message: string; reporterName: string | null;
};
type ConsultationFields = {
  id: string; studentId: string; status: string; preferredChannel: string; scheduledAt: string | null; topic: string;
};

export type ConversationOrigin = { kind: "alert" | "consultation"; id: string };
export type ConversationMatter = ConversationOrigin & {
  label: string;
  detail: string;
  /** ผู้ที่จะเห็นข้อความเมื่อปิดเรื่อง ไม่มีเมื่อระบบเป็นผู้แจ้ง */
  reporter: string | null;
};

/**
 * เรื่องที่ค้างของนักศึกษาซึ่งปิดได้หลังพูดคุย
 * นัดที่ยังไม่ถึงเวลาแสดงเฉพาะเมื่อเปิดฟอร์มจากนัดนั้น กันการปิดนัดล่วงหน้าโดยไม่ตั้งใจ
 */
export function conversationMatters({ studentId, alerts, consultations, origin, now }: {
  studentId: string;
  alerts: readonly AlertFields[];
  consultations: readonly ConsultationFields[];
  origin?: ConversationOrigin;
  now: Date;
}): ConversationMatter[] {
  return [
    ...alerts.flatMap((alert): ConversationMatter[] => {
      const source = incomingSource(alert);
      if (!source || alert.studentId !== studentId || alert.status === "CLOSED") return [];
      return [{
        kind: "alert", id: alert.id, label: stripSeedMarkers(alert.message) || alert.message,
        detail: incomingSourceText(source, alert.reporterName),
        reporter: source === "chat" ? null : alert.reporterName ?? INCOMING_SOURCE_LABEL[source],
      }];
    }),
    ...consultations.flatMap((request): ConversationMatter[] => {
      const past = Boolean(request.scheduledAt && Date.parse(request.scheduledAt) <= now.getTime());
      const closable = request.status === "AWAITING_OUTCOME"
        || (request.status === "ACCEPTED" && request.preferredChannel === "MESSAGE")
        || (request.status === "SCHEDULED" && (past || (origin?.kind === "consultation" && origin.id === request.id)));
      if (request.studentId !== studentId || !closable) return [];
      return [{ kind: "consultation", id: request.id, label: stripSeedMarkers(request.topic) || request.topic, detail: "คำขอปรึกษา", reporter: null }];
    }),
  ];
}
