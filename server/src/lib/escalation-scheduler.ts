import { remindUpcomingAppointments } from "./appointment-reminder";
import { remindFailedBackup } from "./backup-status";
import { followUpConsultations } from "./consultation-reminder";
import { escalationHours, HOUR_MS } from "./escalation-config";
import { claimScreeningReminder, dueScreenings, handOverScreening, screeningsMissingAdvisor } from "./high-risk-screening-notify";
import { logger } from "./logger";
import { remindUnansweredObservations } from "./observation-notify";
import { prisma } from "./prisma";
import { remindUnacceptedReferrals } from "./referral-reminder";
import { remindUnansweredCrisisSignals } from "./student-chat/notify-advisors-of-wellness";
import { openDueSpecialistRequests } from "./specialist-request-escalation";
import { remindOverdueWork } from "./overdue-work";

async function remindDueScreenings(now: Date) {
  const intervalMs = escalationHours().highRisk * HOUR_MS;
  let groups = await dueScreenings(now, intervalMs);
  while (groups.length) {
    for (const source of groups) {
      try {
        const send = await prisma.$transaction(tx => claimScreeningReminder(tx, source, now, intervalMs));
        await send?.();
      } catch {
        logger.error("screening.reminder_failed");
      }
    }
    if (groups.length < 100) break;
    groups = await dueScreenings(now, intervalMs, groups.at(-1));
  }
}

/** ครอบคลุมทุกทางที่เปลี่ยนที่ปรึกษา ทั้งแก้ทีละคน นำเข้า และย้ายทั้งกลุ่ม */
async function handOverScreenings(now: Date) {
  for (const source of await screeningsMissingAdvisor(now)) {
    try {
      const send = await prisma.$transaction((tx) => handOverScreening(tx, source, now));
      await send?.();
    } catch {
      logger.error("screening.hand_over_failed");
    }
  }
}

/** เริ่มทันทีและตรวจทุก 15 นาที ป้องกันงานซ้อนในเครื่องเดียวและแยกความล้มเหลวของแต่ละคิว */
export function scheduleEscalations() {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const now = new Date();
      // ส่งมอบก่อนเตือน เพื่อให้ที่ปรึกษาใหม่ไม่ได้รับเรื่องเดียวกันสองฉบับ
      await handOverScreenings(now).catch(() => logger.error("screening.hand_over_scan_failed"));
      await Promise.all([
        remindDueScreenings(now).catch(() => logger.error("screening.scan_failed")),
        openDueSpecialistRequests(now).catch(() => logger.error("specialist_request.scan_failed")),
        remindUnacceptedReferrals(now).catch(() => logger.error("referral.scan_failed")),
        followUpConsultations(now).catch(() => logger.error("consultation.scan_failed")),
        remindUnansweredObservations(now).catch(() => logger.error("observation.scan_failed")),
        remindUnansweredCrisisSignals(now).catch(() => logger.error("crisis_signal.scan_failed")),
        remindUpcomingAppointments(now).catch(() => logger.error("appointment.scan_failed")),
        remindOverdueWork(now).catch(() => logger.error("overdue_work.scan_failed")),
        remindFailedBackup(now).catch(() => logger.error("backup.check_failed")),
      ]);
    } finally {
      running = false;
    }
  };
  void tick();
  setInterval(() => void tick(), 15 * 60 * 1000).unref();
}
