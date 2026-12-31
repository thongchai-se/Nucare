import { randomInt } from "node:crypto";
import { CareTeacherKind } from "@prisma/client";
import { readAccountProfileMetadata } from "../account-profile-storage";
import { consultationTeacherWhere } from "../care-teacher";
import { logger } from "../logger";
import { prisma } from "../prisma";
import { specialistRoleWhere } from "../specialist-request-escalation";

type Provider = { id: string; name: string; image: string | null };
export type SupportContact = { name: string; phone: string };
export type ChatSupportContacts = { advisors: SupportContact[]; specialist: SupportContact | null };

/** อ่านเบอร์ที่เจ้าของแชร์ไว้ บัญชีที่อ่านไม่ได้ไม่ทำให้เบอร์ของคนอื่นหายไปด้วย */
async function readSharedPhone({ id, image }: Provider): Promise<string | null> {
  try {
    return (await readAccountProfileMetadata(id, image)).phone;
  } catch {
    logger.error("student_chat.support_phone_failed");
    return null;
  }
}

/** คืนที่ปรึกษาทุกคนที่มีเบอร์ และสุ่มผู้เชี่ยวชาญหนึ่งคนจากคนที่มีเบอร์ โดยไม่ซ้ำกับที่ปรึกษาที่แสดงแล้ว */
export async function selectChatSupportContacts(
  advisors: Provider[],
  specialists: Provider[],
  readPhone: (provider: Provider) => Promise<string | null> = readSharedPhone,
  pickIndex: (length: number) => number = randomInt,
): Promise<ChatSupportContacts> {
  const withPhone = await Promise.all(advisors.map(async (advisor) => ({ ...advisor, phone: await readPhone(advisor) })));
  const shown = withPhone.flatMap(({ id, name, phone }) => phone ? [{ id, name, phone }] : []);
  const shownIds = new Set(shown.map(({ id }) => id));
  const remaining = specialists.filter(({ id }) => !shownIds.has(id));
  let specialist: SupportContact | null = null;
  while (remaining.length && !specialist) {
    const index = pickIndex(remaining.length);
    const candidate = remaining[index]!;
    // ย้ายตัวท้ายมาแทนคนที่สุ่มแล้ว จึงอ่านไฟล์เบอร์ของแต่ละคนไม่เกินหนึ่งครั้ง
    remaining[index] = remaining[remaining.length - 1]!;
    remaining.pop();
    const phone = await readPhone(candidate);
    if (phone) specialist = { name: candidate.name, phone };
  }
  return { advisors: shown.map(({ name, phone }) => ({ name, phone })), specialist };
}

/** เบอร์คนจริงสำหรับนักศึกษาคนนี้ ใช้เมื่อแชท AI พบข้อความเสี่ยงสูง */
export async function getChatSupportContacts(studentId: string): Promise<ChatSupportContacts> {
  const select = { id: true, name: true, image: true } as const;
  const [advisors, specialists] = await Promise.all([
    prisma.user.findMany({
      where: consultationTeacherWhere(studentId, CareTeacherKind.ADVISOR), orderBy: [{ name: "asc" }, { id: "asc" }], select,
    }),
    prisma.user.findMany({ where: specialistRoleWhere, select }),
  ]);
  return selectChatSupportContacts(advisors, specialists);
}
