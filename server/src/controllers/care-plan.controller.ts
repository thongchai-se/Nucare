import type { ReferralTarget } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { carePlanSchema, carePlanStepUpdateSchema, readCarePlan, saveCarePlan, setCarePlanStepDone } from "../lib/care-plan";
import { prisma } from "../lib/prisma";

const id = z.string().trim().min(1).max(64);
const planParams = z.object({ referralId: id });
const stepParams = planParams.extend({ stepId: id });
const notYours = "แก้ได้เฉพาะเคสที่คุณดูแลและยังไม่ปิด กรุณารีเฟรชรายการ";

/** แผนการดูแลรายบุคคลของเคส อ่านและแก้ได้เฉพาะผู้ดูแลเคสของทีมนั้น */
export const makeCarePlanHandlers = (target: ReferralTarget) => ({
  read: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    res.setHeader("Cache-Control", "private, no-store");
    const params = planParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: "ข้อมูลเคสไม่ถูกต้อง" });
      return;
    }
    try {
      const plan = await readCarePlan(prisma, { referralId: params.data.referralId, target, actorUserId: req.user!.userId });
      if (!plan) {
        res.status(404).json({ message: "ไม่พบเคสที่คุณดูแล" });
        return;
      }
      res.json(plan);
    } catch (error) {
      next(error);
    }
  },

  save: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const params = planParams.safeParse(req.params);
    const body = carePlanSchema.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ message: "กรุณาระบุเป้าหมายและขั้นตอนอย่างน้อยหนึ่งข้อ" });
      return;
    }
    const scope = { referralId: params.data.referralId, target, actorUserId: req.user!.userId };
    try {
      const result = await prisma.$transaction(async (tx) => {
        const saved = await saveCarePlan(tx, scope, body.data);
        if (saved.kind === "saved") await writeAuditLog({
          actorUserId: scope.actorUserId, action: "care-plan.save", entityType: "CaseReferral", entityId: scope.referralId,
          description: formatAuditMetadata({ count: saved.stepCount }), ipAddress: getRequestIpAddress(req),
        }, tx);
        return saved;
      });
      if (result.kind === "pastDue") {
        res.status(400).json({ message: "กำหนดเสร็จต้องไม่ก่อนวันนี้" });
      } else if (result.kind !== "saved") {
        res.status(409).json({ message: result.kind === "denied" ? notYours : "แผนถูกแก้จากหน้าอื่นแล้ว กรุณาเปิดใหม่" });
      } else {
        res.json({ message: "บันทึกแผนแล้ว" });
      }
    } catch (error) {
      next(error);
    }
  },

  updateStep: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const params = stepParams.safeParse(req.params);
    const body = carePlanStepUpdateSchema.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ message: "ข้อมูลขั้นตอนไม่ถูกต้อง" });
      return;
    }
    const scope = { referralId: params.data.referralId, target, actorUserId: req.user!.userId };
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const done = await setCarePlanStepDone(tx, scope, params.data.stepId, body.data);
        if (done) await writeAuditLog({
          actorUserId: scope.actorUserId, action: "care-plan.step", entityType: "CaseReferral", entityId: scope.referralId,
          description: formatAuditMetadata({ op: body.data.done ? "done" : "reopen" }), ipAddress: getRequestIpAddress(req),
        }, tx);
        return done;
      });
      if (!updated) {
        res.status(409).json({ message: notYours });
        return;
      }
      res.json({ message: "บันทึกแล้ว" });
    } catch (error) {
      next(error);
    }
  },
});
