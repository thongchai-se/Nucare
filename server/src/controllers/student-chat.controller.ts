import { Role } from "@prisma/client";
import { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { prisma } from "../lib/prisma";
import {
  assertActiveHealthDataConsent,
  requireHealthDataConsentForWrite,
  sendHealthDataConsentError,
} from "../lib/health-data-consent";
import { hasAssignedRole } from "../lib/roles";
import {
  getStudentChatPersona,
  listStudentChatPersonasPublic,
  pickStudentChatGreeting,
  STUDENT_CHAT_PERSONA_IDS,
} from "../lib/student-chat/personas";
import { notifyAdvisorsOfWellnessSignals } from "../lib/student-chat/notify-advisors-of-wellness";
import { getStudentChatProvider } from "../lib/student-chat/provider";
import { recordWellnessTrendsFromChatMessage } from "../lib/student-chat/record-wellness-trends";
import { ChatProviderUnavailableError, STUDENT_CHAT_INTENTS } from "../lib/student-chat/types";
import { logger } from "../lib/logger";
import { getChatSupportContacts } from "../lib/student-chat/support-contacts";

const MAX_MESSAGE_LENGTH = 2000;
/** ยาวพอให้ AI จำเรื่องที่เล่าไว้ช่วงต้นห้องได้ ต้องตรงกับจำนวนที่หน้าเว็บส่ง */
const MAX_HISTORY_MESSAGES = 40;

const chatMessageSchema = z.strictObject({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
});

const chatRequestSchema = z.strictObject({
  personaId: z.enum(STUDENT_CHAT_PERSONA_IDS),
  content: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
  history: z.array(chatMessageSchema).max(MAX_HISTORY_MESSAGES).default([]),
  intent: z.enum(STUDENT_CHAT_INTENTS).optional(),
});

const chatMemoryQuerySchema = z.object({
  personaId: z.enum(STUDENT_CHAT_PERSONA_IDS),
});

/** ส่งรายการเพื่อน AI และเบอร์ที่ปรึกษากับผู้เชี่ยวชาญที่ใช้เมื่อพบความเสี่ยง */
export const listStudentChatPersonas = async (req: Request, res: Response): Promise<void> => {
  if (!req.user?.userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  // อ่านเบอร์ไม่ได้ก็ยังเข้าแชทได้ สายด่วน 1323 และ 1669 แสดงอยู่เสมอ
  const supportContacts = await getChatSupportContacts(req.user.userId).catch(() => {
    logger.error("student_chat.support_contacts_failed");
    return { advisors: [], specialist: null };
  });
  res.status(200).json({ personas: listStudentChatPersonasPublic(), supportContacts });
};

/** คงเส้นทางทักทายของเว็บรุ่นเดิม โดยไม่เปิดเผยหัวข้อจากบทสนทนาก่อนหน้า */
export const getStudentChatMemoryGreeting = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = chatMemoryQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid personaId" });
    return;
  }

  const persona = getStudentChatPersona(parsed.data.personaId);
  if (!persona) {
    res.status(400).json({ message: "Unknown persona" });
    return;
  }

  res.status(200).json({ hasMemory: false, greeting: pickStudentChatGreeting(persona), lastTopic: null, lastChattedAt: null });
};

/** รับข้อความแชทหนึ่งรอบแล้วตอบผ่าน ChatProvider ที่ตั้งไว้ (ค่าเริ่มต้น mock) */
export const postStudentChatMessage = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = chatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsed.error.flatten(),
    });
    return;
  }

  try {
    const provider = getStudentChatProvider();
    await assertActiveHealthDataConsent(prisma, userId);
    const reply = await provider.reply(parsed.data);

    // ตรวจซ้ำหลังผู้ให้บริการตอบ เพราะนิสิตอาจถอนความยินยอมระหว่างรอ
    const sendCrisisEmails = await prisma.$transaction(async (tx) => {
      await requireHealthDataConsentForWrite(tx, userId);
      let send: (() => Promise<void>) | null = null;
      if (!reply.blockedReason) {
        const { recordedCodes } = await recordWellnessTrendsFromChatMessage(tx, userId, parsed.data.content, reply.wellnessSignals);
        send = await notifyAdvisorsOfWellnessSignals(tx, userId, recordedCodes);
      }
      await writeAuditLog({
        actorUserId: userId,
        action: reply.blockedReason ? "student.chat.blocked" : "student.chat.message",
        entityType: "StudentChat",
        description: reply.crisisSuggested
          ? "outcome=safety_guidance"
          : reply.blockedReason
            ? `outcome=blocked reason=${reply.blockedReason} persona=${parsed.data.personaId}`
            : `outcome=replied persona=${parsed.data.personaId}`,
        ipAddress: getRequestIpAddress(req),
      }, tx);
      return send;
    });
    void sendCrisisEmails?.().catch(() => logger.error("crisis_signal.email_failed"));

    res.status(200).json({
      reply: {
        role: "assistant" as const,
        content: reply.content,
        blockedReason: reply.blockedReason,
        crisisSuggested: reply.crisisSuggested,
        professionalSupportSuggested: reply.professionalSupportSuggested ?? false,
      },
    });
  } catch (error) {
    if (sendHealthDataConsentError(error, res)) return;
    if (!(error instanceof ChatProviderUnavailableError)) logger.error("Student chat request failed");
    res.status(503).json({ code: "CHAT_UNAVAILABLE", message: new ChatProviderUnavailableError().message });
  }
};
