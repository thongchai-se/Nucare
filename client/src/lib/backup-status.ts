export type BackupStatus = { ok: boolean; state: "ok" | "waiting" | "failed" | "overdue"; lastSuccessAt: string | null };

/** ข้อความสั้นสำหรับแถวสถานะสำรองข้อมูลของผู้ดูแล */
export function backupStatusText(status: BackupStatus): string {
  if (status.state === "waiting") return "รอสำรองรอบแรก";
  const last = status.lastSuccessAt
    ? new Date(status.lastSuccessAt).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" })
    : null;
  if (status.state === "ok") return `ล่าสุด ${last}`;
  return `${status.state === "failed" ? "รอบล่าสุดไม่สำเร็จ" : "เลยกำหนด"} · ${last ? `สำเร็จล่าสุด ${last}` : "ยังไม่เคยสำเร็จ"}`;
}
