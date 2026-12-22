import { readFile } from "node:fs/promises";
import path from "node:path";
import { sendAppEmail } from "./email";
import { logger } from "./logger";
import { sendSecurityAlertWebhook } from "./monitoring";
import { prisma } from "./prisma";
import { buildActiveAdminCountWhere } from "./roles";

const HOUR_MS = 60 * 60 * 1000;
/** สำรองทุกคืน จึงเผื่ออีกสองชั่วโมงให้งานทำเสร็จ */
export const BACKUP_OVERDUE_MS = 26 * HOUR_MS;
const REMIND_EVERY_MS = 24 * HOUR_MS;

export type BackupStatus = { ok: boolean; state: "ok" | "waiting" | "failed" | "overdue"; lastSuccessAt: string | null };
type BackupMarks = { started: Date | null; success: Date | null; failure: Date | null };

/** ตัดสินสถานะจากเวลาที่ service backup บันทึกไว้ ระบบที่เพิ่งติดตั้งรอรอบแรกได้โดยไม่ถือว่าผิดปกติ */
export function evaluateBackup({ started, success, failure }: BackupMarks, now: Date): BackupStatus {
  const lastSuccessAt = success?.toISOString() ?? null;
  if (failure && (!success || failure > success)) return { ok: false, state: "failed", lastSuccessAt };
  const since = success ?? started;
  if (!since || now.getTime() - since.getTime() > BACKUP_OVERDUE_MS) return { ok: false, state: "overdue", lastSuccessAt };
  return { ok: true, state: success ? "ok" : "waiting", lastSuccessAt };
}

async function readMark(directory: string, name: string): Promise<Date | null> {
  const raw = await readFile(path.join(directory, name), "utf8").catch(() => "");
  const seconds = Number(raw.trim());
  return raw.trim() && Number.isFinite(seconds) ? new Date(seconds * 1000) : null;
}

/** อ่านสถานะสำรองข้อมูล คืน null เมื่อชุดติดตั้งนี้ไม่มี service backup */
export async function readBackupStatus(
  now = new Date(),
  directory = process.env.BACKUP_STATUS_DIR?.trim(),
): Promise<BackupStatus | null> {
  if (!directory) return null;
  const [started, success, failure] = await Promise.all(
    ["started", "last-success", "last-failure"].map((name) => readMark(directory, name)),
  );
  return evaluateBackup({ started, success, failure }, now);
}

const listAdminEmails = () =>
  prisma.user.findMany({ where: buildActiveAdminCountWhere(), select: { email: true } });

let lastRemindedAt = 0;

/** แจ้งผู้ดูแลทางอีเมลและ webhook ที่ตั้งไว้ วันละไม่เกินหนึ่งครั้งจนกว่าการสำรองจะกลับมาปกติ */
export async function remindFailedBackup(
  now = new Date(), listAdmins = listAdminEmails, send: typeof sendAppEmail = sendAppEmail,
): Promise<void> {
  const status = await readBackupStatus(now);
  if (!status || status.ok) {
    lastRemindedAt = 0;
    return;
  }
  if (now.getTime() - lastRemindedAt < REMIND_EVERY_MS) return;
  lastRemindedAt = now.getTime();
  logger.error("backup.unhealthy", { state: status.state, lastSuccessAt: status.lastSuccessAt });
  await sendSecurityAlertWebhook({
    action: "backup.unhealthy", entityType: "Backup", metadata: { state: status.state, lastSuccessAt: status.lastSuccessAt },
  });

  const subject = "[NUCARE] การสำรองข้อมูลไม่สำเร็จ";
  const text = "ระบบไม่ได้สำรองข้อมูลตามกำหนด กรุณาแจ้งผู้ดูแลเซิร์ฟเวอร์ให้ตรวจ service backup";
  for (const { email } of await listAdmins()) {
    if (!email) continue;
    const result = await send({ to: email, subject, text, html: `<p>${text}</p>` });
    if (!result.ok && !result.skipped) logger.error("backup.email_failed");
  }
}
