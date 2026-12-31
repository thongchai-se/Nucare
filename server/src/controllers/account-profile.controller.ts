import { Prisma, Role } from "@prisma/client";
import type { Request, Response } from "express";
import { z } from "zod";
import { accountProfileWhere, canManageAccountProfile, parseAccountProfileUpdate, profileAvatarAccessWhere } from "../lib/account-profile";
import { displayAccountImage, readAccountAvatarFile, readAccountProfileMetadata, retireAccountProfile, stageAccountProfile } from "../lib/account-profile-storage";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { prisma } from "../lib/prisma";

const profileSelect = { name: true, image: true, phone: true, officeRoom: true } as const;
const avatarParams = z.strictObject({ userId: z.string().min(1).max(80) });

/** โหลดเฉพาะข้อมูลโปรไฟล์ของเจ้าของบัญชี */
export async function getAccountProfile(req: Request, res: Response): Promise<void> {
  const viewer = req.user;
  if (!viewer || !canManageAccountProfile(viewer)) {
    res.status(403).json({ message: "บัญชีนี้ไม่มีเมนูโปรไฟล์" });
    return;
  }
  const profile = await prisma.user.findFirst({
    where: { id: viewer.userId, ...accountProfileWhere },
    select: profileSelect,
  });
  if (!profile) {
    res.sendStatus(404);
    return;
  }
  const metadata = await readAccountProfileMetadata(viewer.userId, profile.image);
  res.json({ name: profile.name, image: displayAccountImage(viewer.userId, profile.image), phone: viewer.role === Role.STUDENT ? profile.phone : metadata.phone, officeRoom: profile.officeRoom });
}

/** บันทึกข้อมูลและรูปของเจ้าของบัญชีในคำสั่งเดียว */
export async function updateAccountProfile(req: Request, res: Response): Promise<void> {
  const viewer = req.user;
  if (!viewer || !canManageAccountProfile(viewer)) {
    res.status(403).json({ message: "บัญชีนี้ไม่มีเมนูโปรไฟล์" });
    return;
  }
  const input = parseAccountProfileUpdate(req.body);
  if (!input.ok) {
    res.status(400).json({ message: input.message });
    return;
  }
  const isStudent = viewer.role === Role.STUDENT;
  if (isStudent && input.officeRoom !== undefined) {
    res.status(400).json({ message: "บัญชีนักศึกษาไม่มีห้องพักอาจารย์" });
    return;
  }
  const contactPhone = isStudent ? undefined : input.phone;
  let staged: Awaited<ReturnType<typeof stageAccountProfile>> | undefined;
  let previousFile: string | null = null;
  try {
    const result = await prisma.$transaction(async (tx) => {
      // ให้การเปลี่ยนรูปและเบอร์พร้อมกันอ่านรุ่นล่าสุดของบัญชีเดียวกันทุกครั้ง
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${viewer.userId} FOR UPDATE`;
      const before = await tx.user.findUniqueOrThrow({
        where: { id: viewer.userId, ...accountProfileWhere },
        select: profileSelect,
      });
      const previous = await readAccountProfileMetadata(viewer.userId, before.image);
      previousFile = previous.file;
      if (contactPhone !== undefined || input.image !== undefined) {
        staged = await stageAccountProfile(viewer.userId, previous, { phone: contactPhone, image: input.image });
      }
      const updated = await tx.user.update({
        where: { id: viewer.userId, ...accountProfileWhere },
        data: { phone: isStudent ? input.phone : undefined, officeRoom: input.officeRoom, image: staged?.reference },
        select: profileSelect,
      });
      const state = (value: unknown) => value === undefined ? undefined : value ? "set" : "cleared";
      await writeAuditLog({
        actorUserId: viewer.userId, action: "account.profile.update", entityType: "User", entityId: viewer.userId,
        description: formatAuditMetadata({ phone: state(input.phone), officeRoom: state(input.officeRoom), image: state(input.image) }),
        ipAddress: getRequestIpAddress(req),
      }, tx);
      return { before, previous, updated };
    });
    if (staged) await retireAccountProfile(viewer.userId, result.before.image, result.previous.file, staged.metadata.file);
    const { updated } = result;
    res.json({
      name: updated.name,
      image: displayAccountImage(viewer.userId, updated.image),
      phone: isStudent ? updated.phone : (staged?.metadata ?? result.previous).phone,
      officeRoom: updated.officeRoom,
    });
  } catch (error) {
    const rejected = staged;
    if (rejected?.reference) {
      const current = await prisma.user.findUnique({ where: { id: viewer.userId }, select: { image: true } }).catch(() => undefined);
      if (current !== undefined && current?.image !== rejected.reference) {
        await retireAccountProfile(viewer.userId, rejected.reference, rejected.metadata.file, previousFile);
      }
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      res.sendStatus(404);
      return;
    }
    throw error;
  }
}

/** ส่งรูปเมื่อผู้ใช้มีสิทธิ์เห็นเจ้าของรูปเท่านั้น */
export async function getAccountAvatar(req: Request, res: Response): Promise<void> {
  const viewer = req.user;
  const params = avatarParams.safeParse(req.params);
  if (!viewer || !params.success) {
    res.sendStatus(404);
    return;
  }
  const profile = await prisma.user.findFirst({
    where: { id: params.data.userId, ...profileAvatarAccessWhere(viewer.userId, viewer.role === Role.STUDENT) },
    select: { id: true, image: true },
  });
  if (!profile) {
    res.sendStatus(404);
    return;
  }
  const { file, legacyImage } = await readAccountProfileMetadata(profile.id, profile.image);
  if (file) {
    const bytes = await readAccountAvatarFile(profile.id, file);
    if (bytes) {
      res.type(file.slice(file.lastIndexOf(".") + 1)).send(bytes);
      return;
    }
  } else if (legacyImage) {
    res.redirect(302, legacyImage);
    return;
  }
  res.sendStatus(404);
}
