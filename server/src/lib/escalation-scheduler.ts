import { followUpConsultations } from "./consultation-reminder";
import { escalationHours, HOUR_MS } from "./escalation-config";
import { claimScreeningReminder, dueScreenings } from "./high-risk-screening-notify";
import { logger } from "./logger";
import { remindUnansweredObservations } from "./observation-notify";
import { prisma } from "./prisma";
import { remindUnacceptedReferrals } from "./referral-reminder";
import { openDueSpecialistRequests } from "./specialist-request-escalation";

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

/** เริ่มทันทีและตรวจทุก 15 นาที ป้องกันงานซ้อนในเครื่องเดียวและแยกความล้มเหลวของแต่ละคิว */
export function scheduleEscalations() {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const now = new Date();
      await Promise.all([
        remindDueScreenings(now).catch(() => logger.error("screening.scan_failed")),
        openDueSpecialistRequests(now).catch(() => logger.error("specialist_request.scan_failed")),
        remindUnacceptedReferrals(now).catch(() => logger.error("referral.scan_failed")),
        followUpConsultations(now).catch(() => logger.error("consultation.scan_failed")),
        remindUnansweredObservations(now).catch(() => logger.error("observation.scan_failed")),
      ]);
    } finally {
      running = false;
    }
  };
  void tick();
  setInterval(() => void tick(), 15 * 60 * 1000).unref();
}
