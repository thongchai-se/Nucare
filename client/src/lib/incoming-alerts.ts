type AlertFields = { type: string; sourceType: string | null; priority: string };

export type IncomingSource = "teacher" | "development" | "chat";

/** ที่มาของเรื่องที่แจ้งถึงที่ปรึกษา คืน null ถ้าไม่ใช่เรื่องที่แจ้งเข้ามา ต้องตรงกับ incomingAlertWhere ฝั่ง server */
export function incomingSource(alert: AlertFields): IncomingSource | null {
  if (alert.type === "ADVISOR_FOLLOW_UP" && alert.sourceType === "StudentWellnessTrend" && alert.priority === "CRITICAL") return "chat";
  if (alert.sourceType === "StudentCareCoordination") return "development";
  return alert.type === "BEHAVIOR_REPORTED" || alert.sourceType === "BehaviorRecord" ? "teacher" : null;
}

/** ผู้สอนเลือกระดับเร่งด่วนตอนแจ้งข้อสังเกต */
export const isUrgentReport = (alert: AlertFields): boolean =>
  incomingSource(alert) === "teacher" && (alert.priority === "HIGH" || alert.priority === "CRITICAL");

export const INCOMING_SOURCE_LABEL: Record<IncomingSource, string> = {
  teacher: "ข้อสังเกตจากอาจารย์",
  development: "งานพัฒนานักศึกษาขอให้ติดตาม",
  chat: "ระบบพบจากแชท AI",
};

/** ใส่ชื่อผู้แจ้งต่อท้ายที่มา ถ้าไม่มีชื่อแสดงเฉพาะที่มา */
export const incomingSourceText = (source: IncomingSource, reporterName?: string | null): string =>
  reporterName ? `${INCOMING_SOURCE_LABEL[source]} · ${reporterName}` : INCOMING_SOURCE_LABEL[source];
