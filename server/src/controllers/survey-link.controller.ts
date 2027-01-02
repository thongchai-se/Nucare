import type { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { prisma } from "../lib/prisma";
import { readSurveyLinkMap, saveSurveyLink, SurveyLinkError, surveyLinkInputSchema } from "../lib/survey-links";

/** แผนผังแบบสอบถามและเงื่อนไขของทุกเส้น สำหรับงานพัฒนานักศึกษา */
export const getSurveyLinks = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.set("Cache-Control", "private, no-store").json(await readSurveyLinkMap(prisma));
  } catch (error) {
    next(error);
  }
};

const sendLinkError = (error: unknown, res: Response, next: NextFunction) => {
  if (error instanceof SurveyLinkError) res.status(error.status).json({ message: error.message });
  else if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
    res.status(404).json({ message: "ไม่พบเส้นโยงนี้ อาจมีคนลบไปแล้ว" });
  } else next(error);
};

/** เพิ่มเส้น หรือแก้เส้นเดิมเมื่อมี id ในเส้นทาง แล้วส่งแผนผังล่าสุดกลับ */
export const putSurveyLink = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const parsed = surveyLinkInputSchema.safeParse(req.body);
  if (!parsed.success || !req.user) {
    res.status(400).json({ message: "ข้อมูลเส้นโยงไม่ครบ กรุณาตรวจเงื่อนไขอีกครั้ง" });
    return;
  }
  const linkId = req.params.linkId as string | undefined;
  const actorUserId = req.user.userId;
  try {
    await prisma.$transaction(async (tx) => {
      const saved = await saveSurveyLink(tx, parsed.data, linkId);
      await writeAuditLog({
        actorUserId, action: linkId ? "admin.survey.link.update" : "admin.survey.link.create",
        entityType: "SurveyLink", entityId: saved.id, description: saved.summary,
        ipAddress: getRequestIpAddress(req),
      }, tx);
    });
    res.status(linkId ? 200 : 201).json(await readSurveyLinkMap(prisma));
  } catch (error) {
    sendLinkError(error, res, next);
  }
};

/** ลบเส้นโยง แบบที่ส่งให้นักศึกษาไปแล้วยังทำต่อได้ */
export const deleteSurveyLink = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    await prisma.$transaction(async (tx) => {
      const removed = await tx.surveyLink.delete({
        where: { id: req.params.linkId }, select: { id: true, fromSurvey: { select: { title: true } }, toSurvey: { select: { title: true } } },
      });
      await writeAuditLog({
        actorUserId: req.user?.userId, action: "admin.survey.link.delete", entityType: "SurveyLink", entityId: removed.id,
        description: `เลิกโยง ${removed.fromSurvey.title} ไป ${removed.toSurvey.title}`,
        ipAddress: getRequestIpAddress(req),
      }, tx);
    });
    res.json(await readSurveyLinkMap(prisma));
  } catch (error) {
    sendLinkError(error, res, next);
  }
};
