import { Role } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import {
  contentPageInput, contentPageOrder, contentPageUpdate, isDuplicateSlug, publicPageQuery, publicPageSelect,
} from "../lib/content-page";
import { prisma } from "../lib/prisma";
import { privacyHandler } from "./student-privacy.controller";

const MAX_PAGES = 200;
const params = z.object({ pageId: z.string().trim().min(1).max(64) });
const invalid = "กรุณาตรวจชื่อหน้า เนื้อหา และลิงก์ ลิงก์ใช้ได้เฉพาะ a-z ตัวเลข และขีดกลาง";
const duplicated = "มีหน้าที่ใช้ลิงก์นี้แล้ว กรุณาใช้ลิงก์อื่น";
const changed = "หน้านี้ถูกแก้หรือลบไปแล้ว กรุณาเปิดใหม่";

/** รายการหน้าทั้งหมดรวมฉบับร่าง */
export const listContentPages = privacyHandler(Role.ADMIN, async (_req, res) => {
  res.json({ pages: await prisma.contentPage.findMany({ orderBy: contentPageOrder, take: MAX_PAGES }) });
});

/** สร้างหน้าใหม่ เริ่มเป็นฉบับร่างหรือเผยแพร่ทันทีก็ได้ */
export const createContentPage = privacyHandler(Role.ADMIN, async (req, res, actorUserId) => {
  const input = contentPageInput.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ message: invalid });
    return;
  }
  if (await prisma.contentPage.count() >= MAX_PAGES) {
    res.status(409).json({ message: "มีหน้าครบจำนวนสูงสุดแล้ว กรุณาลบหน้าที่ไม่ใช้" });
    return;
  }
  try {
    const page = await prisma.$transaction(async (tx) => {
      const created = await tx.contentPage.create({ data: { ...input.data, updatedByUserId: actorUserId } });
      await writeAuditLog({
        actorUserId, action: "admin.content-page.create", entityType: "ContentPage", entityId: created.id,
        description: formatAuditMetadata({ published: created.isPublished }), ipAddress: getRequestIpAddress(req),
      }, tx);
      return created;
    });
    res.status(201).json({ page });
  } catch (error) {
    if (!isDuplicateSlug(error)) throw error;
    res.status(409).json({ message: duplicated });
  }
});

/** แก้หน้าเดิม ปฏิเสธเมื่อมีคนแก้ไปก่อนหน้า */
export const updateContentPage = privacyHandler(Role.ADMIN, async (req, res, actorUserId) => {
  const target = params.safeParse(req.params);
  const input = contentPageUpdate.safeParse(req.body);
  if (!target.success || !input.success) {
    res.status(400).json({ message: invalid });
    return;
  }
  const { updatedAt, ...data } = input.data;
  const id = target.data.pageId;
  try {
    const page = await prisma.$transaction(async (tx) => {
      const { count } = await tx.contentPage.updateMany({ where: { id, updatedAt: new Date(updatedAt) }, data: { ...data, updatedByUserId: actorUserId } });
      if (!count) return null;
      await writeAuditLog({
        actorUserId, action: "admin.content-page.update", entityType: "ContentPage", entityId: id,
        description: formatAuditMetadata({ published: data.isPublished }), ipAddress: getRequestIpAddress(req),
      }, tx);
      return tx.contentPage.findUniqueOrThrow({ where: { id } });
    });
    if (page) res.json({ page });
    else res.status(409).json({ message: changed });
  } catch (error) {
    if (!isDuplicateSlug(error)) throw error;
    res.status(409).json({ message: duplicated });
  }
});

export const deleteContentPage = privacyHandler(Role.ADMIN, async (req, res, actorUserId) => {
  const target = params.safeParse(req.params);
  if (!target.success) {
    res.status(400).json({ message: "ข้อมูลหน้าไม่ถูกต้อง" });
    return;
  }
  const id = target.data.pageId;
  const deleted = await prisma.$transaction(async (tx) => {
    const { count } = await tx.contentPage.deleteMany({ where: { id } });
    if (count) await writeAuditLog({
      actorUserId, action: "admin.content-page.delete", entityType: "ContentPage", entityId: id,
      description: formatAuditMetadata({ op: "delete" }), ipAddress: getRequestIpAddress(req),
    }, tx);
    return count;
  });
  if (deleted) res.json({ message: "ลบหน้าแล้ว" });
  else res.status(404).json({ message: changed });
});

/** รายชื่อหน้าที่เผยแพร่ ใช้กับเมนูท้ายเว็บ หน้ารวมหลักสูตร และ sitemap */
export const listPublicContentPages = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const pages = await prisma.contentPage.findMany({
      where: { isPublished: true }, orderBy: contentPageOrder, take: MAX_PAGES,
      select: { kind: true, slug: true, title: true, summary: true, updatedAt: true },
    });
    res.set("Cache-Control", "public, max-age=30").json({ pages });
  } catch (error) {
    next(error);
  }
};

/** เนื้อหาหน้าเดียวที่เผยแพร่แล้ว ฉบับร่างตอบเหมือนไม่มีหน้า */
export const getPublicContentPage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const query = publicPageQuery.safeParse(req.params);
  if (!query.success) {
    res.status(404).json({ message: "ไม่พบหน้านี้" });
    return;
  }
  try {
    const page = await prisma.contentPage.findFirst({ where: { ...query.data, isPublished: true }, select: publicPageSelect });
    if (page) res.set("Cache-Control", "public, max-age=30").json({ page });
    else res.status(404).json({ message: "ไม่พบหน้านี้" });
  } catch (error) {
    next(error);
  }
};
