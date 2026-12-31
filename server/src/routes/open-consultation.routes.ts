import type { OpenConsultationAuthor } from "@prisma/client";
import { Router, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { createRoomIntake } from "../controllers/case-intake.controller";
import { getRequestIpAddress } from "../lib/audit-log";
import { FRIENDLY_INTERNAL_ERROR } from "../lib/http-error-message";
import { logger } from "../lib/logger";
import {
  claimOpenConsultation,
  countWaitingOpenConsultations,
  endOpenConsultation,
  OPEN_CONSULTATION_MESSAGE_LIMIT,
  OpenConsultationError,
  readOpenConsultation,
  referIdentifiedRoomToHospital,
  revealOpenConsultationIdentity,
  sendOpenConsultationMessage,
  startOpenConsultation,
  type OpenConsultationActor,
} from "../lib/open-consultation";
import { scheduleWaitingRoomEmail } from "../lib/waiting-room-email";
import { openConsultationWriteRateLimit } from "../middleware/rate-limit.middleware";
import { requireHealthDataConsent, sendHealthDataConsentError } from "../lib/health-data-consent";

const roomId = z.string().trim().min(1).max(64);
const sequence = z.string().regex(/^\d{1,10}$/).transform(Number).pipe(z.number().int().max(2_147_483_647));
const cursorSchema = z.strictObject({
  roomId: roomId.optional(), after: sequence.optional(), before: sequence.optional(),
}).refine(({ roomId, after, before }) =>
  (after === undefined && before === undefined) || Boolean(roomId && (after === undefined) !== (before === undefined)));
const startSchema = z.strictObject({ mode: z.enum(["ANONYMOUS", "IDENTIFIED"]) });
const roomSchema = z.strictObject({ roomId });
const messageSchema = z.strictObject({
  roomId,
  clientMessageId: z.string().regex(/^[a-f0-9]{32}$/),
  body: z.string().trim().min(1).max(OPEN_CONSULTATION_MESSAGE_LIMIT),
});

/** ลงทะเบียน API ห้องสนทนาภายใต้เราเตอร์ที่ตรวจ session และบทบาทของผู้ใช้แล้ว */
export function openConsultationRoutes(author: OpenConsultationAuthor) {
  const router = Router();

  function handle<Schema extends z.ZodType>(
    schema: Schema,
    source: "body" | "query",
    operation: (actor: OpenConsultationActor, input: z.output<Schema>, response: Response) => Promise<void>,
  ): RequestHandler {
    return async (req, res) => {
      if (!req.user) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }
      const parsed = schema.safeParse(req[source]);
      if (!parsed.success) {
        res.status(400).json({ message: "ข้อมูลห้องสนทนาไม่ถูกต้อง" });
        return;
      }
      try {
        await operation({ id: req.user.userId, author, ipAddress: getRequestIpAddress(req) }, parsed.data, res);
      } catch (error) {
        if (sendHealthDataConsentError(error, res)) return;
        if (error instanceof OpenConsultationError) {
          res.status(error.status).json({ message: error.message });
          return;
        }
        // ข้อผิดพลาดของฐานข้อมูลอาจมีข้อความสนทนาที่ส่งเข้ามา
        logger.error("open-consultation.operation_failed");
        res.status(500).json({ message: FRIENDLY_INTERNAL_ERROR });
      }
    };
  }

  router.get("/", handle(cursorSchema, "query", async (actor, input, res) => {
    res.json(await readOpenConsultation(actor, input));
  }));
  if (author === "STUDENT") {
    router.post("/start", requireHealthDataConsent, openConsultationWriteRateLimit, handle(startSchema, "body", async (actor, input, res) => {
      const newRoomId = await startOpenConsultation(actor.id, input.mode, { ipAddress: actor.ipAddress });
      if (newRoomId) scheduleWaitingRoomEmail(newRoomId);
      res.sendStatus(204);
    }));
    router.post("/reveal", requireHealthDataConsent, openConsultationWriteRateLimit, handle(roomSchema, "body", async (actor, input, res) => {
      await revealOpenConsultationIdentity(actor, input.roomId);
      res.sendStatus(204);
    }));
  } else {
    router.get("/queue-status", handle(z.strictObject({}), "query", async (actor, _input, res) => {
      res.json({ count: await countWaitingOpenConsultations(actor.id) });
    }));
    router.post("/claim", openConsultationWriteRateLimit, handle(roomSchema, "body", async (actor, input, res) => {
      await claimOpenConsultation(actor.id, input.roomId, actor.ipAddress);
      res.sendStatus(204);
    }));
    router.post("/case", openConsultationWriteRateLimit, createRoomIntake);
    router.post("/hospital-referral", openConsultationWriteRateLimit, handle(roomSchema, "body", async (actor, input, res) => {
      await referIdentifiedRoomToHospital(actor.id, input.roomId, actor.ipAddress);
      res.sendStatus(204);
    }));
  }
  router.post("/messages", openConsultationWriteRateLimit, handle(messageSchema, "body", async (actor, input, res) => {
    await sendOpenConsultationMessage(actor, input);
    res.sendStatus(204);
  }));
  router.post("/end", openConsultationWriteRateLimit, handle(roomSchema, "body", async (actor, input, res) => {
    await endOpenConsultation(actor, input.roomId);
    res.sendStatus(204);
  }));

  return router;
}
