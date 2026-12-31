import { Role } from "@prisma/client";
import type { Request, Response } from "express";
import { getRequestIpAddress } from "../lib/audit-log";
import { logger } from "../lib/logger";
import { hasAssignedRole } from "../lib/roles";
import { CrisisContactError, crisisContactSchema, recordCrisisContact } from "../lib/student-chat/crisis-contact";

const CONTACT_ROLES = [Role.ADVISOR, Role.MENTAL_HEALTH, Role.STUDENT_DEVELOPMENT] as const;

/** บันทึกผลหลังติดต่อนักศึกษาที่แชท AI แจ้งว่าต้องติดต่อโดยเร็ว */
export async function createCrisisContact(req: Request, res: Response): Promise<void> {
  const roles = CONTACT_ROLES.filter((role) => hasAssignedRole(req.user, role));
  if (!req.user?.userId || !roles.length) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }
  const parsed = crisisContactSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "กรุณาเลือกผลการติดต่อ" });
    return;
  }
  try {
    await recordCrisisContact(parsed.data, { userId: req.user.userId, roles, ipAddress: getRequestIpAddress(req) });
    res.status(201).json({ message: "บันทึกผลการติดต่อแล้ว" });
  } catch (error) {
    if (error instanceof CrisisContactError) {
      res.status(error.status).json({ message: error.message });
      return;
    }
    logger.error("crisis_contact.failed");
    res.status(500).json({ message: "บันทึกผลการติดต่อไม่สำเร็จ กรุณาลองใหม่" });
  }
}
