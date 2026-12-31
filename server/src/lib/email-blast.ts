import { EmailBlastStatus, Role, type Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { sendAppEmail } from "./email";
import { logger } from "./logger";
import { chunkList } from "./notify-batch";
import { MAX_STUDY_YEAR, MIN_STUDY_YEAR } from "./study-year";

const BATCH_SIZE = 5;
/** ไม่มีความคืบหน้านานเกินนี้ถือว่ารอบส่งหยุดกลางคัน เช่น เซิร์ฟเวอร์เริ่มใหม่ */
const STALLED_AFTER_MS = 5 * 60_000;

const STUDY_YEARS = Array.from({ length: MAX_STUDY_YEAR - MIN_STUDY_YEAR + 1 }, (_, index) => MIN_STUDY_YEAR + index);
export const EMAIL_BLAST_AUDIENCES = ["everyone", "students", "staff", ...STUDY_YEARS.map((year) => `year-${year}`)] as const;

export const emailBlastAudienceSchema = z.string().refine(
  (value) => (EMAIL_BLAST_AUDIENCES as readonly string[]).includes(value), "กลุ่มผู้รับไม่ถูกต้อง",
);
export const emailBlastInput = z.strictObject({
  audience: emailBlastAudienceSchema,
  subject: z.string().trim().min(1).max(150).regex(/^[^\r\n]*$/, "หัวข้อต้องอยู่ในบรรทัดเดียว"),
  body: z.string().trim().min(1).max(5000),
});

/** ผู้รับเฉพาะบัญชีที่เปิดใช้งาน กลุ่มบุคลากรคือทุกบัญชีที่ไม่ใช่นักศึกษา */
export function emailBlastAudienceWhere(audience: string): Prisma.UserWhereInput {
  const active = { isActive: true };
  if (audience === "everyone") return active;
  if (audience === "staff") return { ...active, role: { not: Role.STUDENT } };
  const students = { ...active, role: Role.STUDENT };
  return audience === "students" ? students : { ...students, studyYear: Number(audience.slice("year-".length)) };
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** ข้อความล้วนจากแอดมินถูก escape ก่อนใส่ HTML จึงฝังแท็กหรือสคริปต์ไม่ได้ */
export function emailBlastHtml(body: string): string {
  return body.split(/\n{2,}/).map((part) => `<p>${escapeHtml(part).replaceAll("\n", "<br>")}</p>`).join("");
}

/** นับผู้รับที่มีอีเมลและผู้ที่ส่งไม่ได้เพราะไม่มีอีเมล */
export async function countEmailBlastRecipients(db: Pick<Prisma.TransactionClient, "user">, audience: string) {
  const where = emailBlastAudienceWhere(audience);
  const [total, recipients] = await Promise.all([
    db.user.count({ where }), db.user.count({ where: { ...where, email: { contains: "@" } } }),
  ]);
  return { recipients, withoutEmail: total - recipients };
}

export const isEmailBlastStalled = (blast: { status: EmailBlastStatus; updatedAt: Date }, now = new Date()) =>
  blast.status === EmailBlastStatus.SENDING && now.getTime() - blast.updatedAt.getTime() > STALLED_AFTER_MS;

/** จองรอบส่งภายใต้ล็อกเดียว การกดส่งพร้อมกันจึงไม่ทำให้ผู้รับได้อีเมลซ้ำ */
export async function reserveEmailBlast(
  tx: Prisma.TransactionClient, input: z.infer<typeof emailBlastInput>, actorUserId: string, now = new Date(),
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('nucare:email-blast'))`;
  const running = await tx.emailBlast.count({
    where: { status: EmailBlastStatus.SENDING, updatedAt: { gte: new Date(now.getTime() - STALLED_AFTER_MS) } },
  });
  if (running) return { outcome: "busy" } as const;
  const users = await tx.user.findMany({
    where: { ...emailBlastAudienceWhere(input.audience), email: { contains: "@" } }, select: { email: true }, orderBy: { id: "asc" },
  });
  if (!users.length) return { outcome: "empty" } as const;
  const blast = await tx.emailBlast.create({ data: { ...input, actorUserId, recipientCount: users.length } });
  return { outcome: "reserved", blast, recipients: users.flatMap(({ email }) => email ?? []) } as const;
}

/** ส่งทีละชุดเล็กและแยกฉบับต่อคน ผู้รับจึงไม่เห็นอีเมลของคนอื่น และบันทึกความคืบหน้าทุกชุด */
export async function deliverEmailBlast(
  db: Pick<PrismaClient, "emailBlast">, blast: { id: string; subject: string; body: string }, recipients: readonly string[],
  send: typeof sendAppEmail = sendAppEmail,
): Promise<void> {
  const message = { subject: blast.subject, text: blast.body, html: emailBlastHtml(blast.body) };
  let sentCount = 0;
  let failedCount = 0;
  for (const batch of chunkList(recipients, BATCH_SIZE)) {
    const results = await Promise.allSettled(batch.map((to) => send({ to, ...message })));
    const sent = results.filter((result) => result.status === "fulfilled" && result.value.ok).length;
    sentCount += sent;
    failedCount += batch.length - sent;
    await db.emailBlast.update({ where: { id: blast.id }, data: { sentCount, failedCount } });
  }
  await db.emailBlast.update({ where: { id: blast.id }, data: { status: EmailBlastStatus.COMPLETED } });
  if (failedCount) logger.error("email_blast.partial_failure", { failedCount });
}
