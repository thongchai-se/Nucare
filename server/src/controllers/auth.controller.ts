import { Prisma, Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "crypto";
import { CookieOptions, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { displayAccountImage } from "../lib/account-profile-storage";
import { isCurrentCredentialVersion, replaceAccountCredential } from "../lib/account-credential";
import { resolveAuthCookieSecure } from "../lib/auth-cookie";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { requireEnv } from "../lib/env";
import { prisma } from "../lib/prisma";
import { getAssignedRoles } from "../lib/roles";
import { getLoginOptions, isSessionMethodAllowed } from "../lib/sso";
import { formatStudentIdForResponse } from "../lib/user-format";
import { AuthTokenPayload } from "../middleware/auth.middleware";

const ACCESS_TOKEN_COOKIE = "accessToken";
const REFRESH_TOKEN_COOKIE = "refreshToken";
const ACCESS_TOKEN_MAX_AGE_MS = 15 * 60 * 1000;
const REFRESH_TOKEN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const REFRESH_CONCURRENCY_WINDOW_MS = 5_000;

const isConcurrentRefresh = (rotatedAt: Date, now = Date.now()): boolean =>
  now - rotatedAt.getTime() <= REFRESH_CONCURRENCY_WINDOW_MS;

const sendRefreshConflict = (res: Response): void => {
  res.status(409).json({ code: "REFRESH_IN_PROGRESS", message: "Session refresh in progress" });
};
const LOGIN_FAILED_MESSAGE = "Invalid credentials";
const STUDENT_ID_PATTERN = /^\d{9}-\d$/;

const loginSchema = z
  .object({
    identifier: z.string().trim().min(3, LOGIN_FAILED_MESSAGE).max(120, LOGIN_FAILED_MESSAGE),
    password: z.string().min(8, LOGIN_FAILED_MESSAGE).max(128, LOGIN_FAILED_MESSAGE),
  })
  .strict()
  .superRefine((data, context) => {
    const identifier = data.identifier.trim();
    const isStudentIdInput = !identifier.includes("@") && /^[0-9-]+$/.test(identifier);

    if (isStudentIdInput && !STUDENT_ID_PATTERN.test(identifier)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["identifier"],
        message: LOGIN_FAILED_MESSAGE,
      });
    }
  });

const getAccessSecret = (): string => {
  return requireEnv("JWT_ACCESS_SECRET");
};

const getRefreshSecret = (): string => {
  return requireEnv("JWT_REFRESH_SECRET");
};

const buildCookieOptions = (maxAge: number): CookieOptions => ({
  httpOnly: true,
  secure: resolveAuthCookieSecure(),
  sameSite: "lax",
  maxAge,
  path: "/",
});

const clearCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: resolveAuthCookieSecure(),
  sameSite: "lax",
  path: "/",
};

const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");

type CredentialUser = { id: string; role: Role; additionalRoles?: Role[] | null; credentialVersion: number };

const sessionClaims = (user: CredentialUser, sso: boolean) => ({
  userId: user.id, role: user.role, roles: getAssignedRoles(user), credentialVersion: user.credentialVersion,
  ...(sso ? { sso } : {}),
});

const createAccessToken = (user: CredentialUser, sso: boolean): string =>
  jwt.sign(sessionClaims(user, sso), getAccessSecret(), { expiresIn: "15m" });

const createRefreshToken = (user: CredentialUser, sso: boolean): string =>
  jwt.sign(sessionClaims(user, sso), getRefreshSecret(), {
    expiresIn: "7d",
    jwtid: randomBytes(16).toString("hex"),
  });

const setAuthCookies = (res: Response, accessToken: string, refreshToken: string): void => {
  res.cookie(ACCESS_TOKEN_COOKIE, accessToken, buildCookieOptions(ACCESS_TOKEN_MAX_AGE_MS));
  res.cookie(REFRESH_TOKEN_COOKIE, refreshToken, buildCookieOptions(REFRESH_TOKEN_MAX_AGE_MS));
};

const clearAuthCookies = (res: Response): void => {
  res.clearCookie(ACCESS_TOKEN_COOKIE, clearCookieOptions);
  res.clearCookie(REFRESH_TOKEN_COOKIE, clearCookieOptions);
};

/** ออกเซสชันแบบเดียวกันทั้งรหัสผ่านและ SSO */
export const startAuthSession = async (res: Response, user: CredentialUser, sso: boolean): Promise<void> => {
  const accessToken = createAccessToken(user, sso);
  const refreshToken = createRefreshToken(user, sso);
  await prisma.refreshToken.deleteMany({
    where: { userId: user.id, expiresAt: { lt: new Date() } },
  });
  await prisma.refreshToken.create({
    data: {
      token: hashToken(refreshToken),
      userId: user.id,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_MAX_AGE_MS),
    },
  });
  setAuthCookies(res, accessToken, refreshToken);
};

export const writeAuthAuditLog = async (input: {
  action: string;
  actorUserId?: string | null;
  description: string;
  entityId?: string | null;
  entityType: string;
  ipAddress?: string | null;
}): Promise<void> => {
  try {
    await writeAuditLog(input);
  } catch (error) {
    logger.error("Auth audit log error:", error);
  }
};

const sanitizeUser = (user: {
  id: string;
  name: string;
  studentId: string | null;
  employeeId: string | null;
  email: string | null;
  studyYear: number | null;
  section: string | null;
  program?: string | null;
  phone?: string | null;
  guardianPhone?: string | null;
  mustChangePassword: boolean;
  role: Role;
  additionalRoles?: Role[] | null;
  image: string | null;
  createdAt: Date;
  updatedAt: Date;
}, sso = false) => ({
  id: user.id,
  name: user.name,
  studentId: formatStudentIdForResponse(user.studentId),
  employeeId: user.employeeId,
  email: user.email,
  studyYear: user.studyYear ?? null,
  section: user.section ?? null,
  program: user.program ?? null,
  phone: user.phone ?? null,
  guardianPhone: user.guardianPhone ?? null,
  mustChangePassword: user.mustChangePassword && !sso,
  role: user.role,
  roles: getAssignedRoles({
    role: user.role,
    additionalRoles: user.additionalRoles || [],
  }),
  image: displayAccountImage(user.id, user.image),
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

const findActiveUserForSession = async (userId: string, db: Pick<Prisma.TransactionClient, "user"> = prisma) =>
  db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      studentId: true,
      employeeId: true,
      email: true,
      studyYear: true,
      section: true,
      program: true,
      phone: true,
      guardianPhone: true,
      role: true,
      additionalRoles: true,
      image: true,
      isActive: true,
      credentialVersion: true,
      mustChangePassword: true,
      createdAt: true,
      updatedAt: true,
    },
  });

const findUserByIdentifier = async (identifier: string) => {
  const normalized = identifier.trim();
  const normalizedEmail = normalized.toLowerCase();
  const digitsOnly = normalized.replace(/\D/g, "");
  const studentIdWithDash =
    digitsOnly.length === 10
      ? `${digitsOnly.slice(0, 9)}-${digitsOnly.slice(9)}`
      : undefined;

  return prisma.user.findFirst({
    where: {
      OR: [
        { studentId: normalized },
        digitsOnly ? { studentId: digitsOnly } : undefined,
        studentIdWithDash ? { studentId: studentIdWithDash } : undefined,
        { employeeId: normalized },
        { email: normalizedEmail },
      ].filter(Boolean) as Prisma.UserWhereInput[],
    },
  });
};

const resolveLoginIdentifierKind = (identifier: string): "email" | "studentId" | "employeeId" => {
  if (identifier.includes("@")) {
    return "email";
  }
  if (STUDENT_ID_PATTERN.test(identifier) || /^[0-9-]+$/.test(identifier)) {
    return "studentId";
  }
  return "employeeId";
};

/** ปฏิเสธการใช้รหัสผ่านเมื่อเปิดใช้เฉพาะ SSO */
const rejectPasswordLogin = (res: Response): boolean => {
  if (getLoginOptions().password) return false;
  res.status(403).json({ code: "SSO_REQUIRED", message: "กรุณาเข้าสู่ระบบด้วย KKU SSO" });
  return true;
};

export const login = async (req: Request, res: Response): Promise<void> => {
  if (rejectPasswordLogin(res)) return;
  const parsed = loginSchema.safeParse(req.body);
  const ipAddress = getRequestIpAddress(req);

  if (!parsed.success) {
    res.status(401).json({ message: LOGIN_FAILED_MESSAGE });
    return;
  }

  try {
    const { identifier, password } = parsed.data;
    const identifierKind = resolveLoginIdentifierKind(identifier);
    const user = await findUserByIdentifier(identifier);

    if (!user || !user.isActive) {
      await writeAuthAuditLog({
        action: "auth.login.failed",
        description: formatAuditMetadata({
          outcome: "failed",
          reason: user ? "inactive" : "not_found",
          identifierKind,
        }),
        entityType: "AuthSession",
        ipAddress,
      });
      res.status(401).json({ message: LOGIN_FAILED_MESSAGE });
      return;
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      await writeAuthAuditLog({
        action: "auth.login.failed",
        actorUserId: user.id,
        description: formatAuditMetadata({
          outcome: "failed",
          reason: "bad_password",
          identifierKind,
        }),
        entityType: "AuthSession",
        entityId: user.id,
        ipAddress,
      });
      res.status(401).json({ message: LOGIN_FAILED_MESSAGE });
      return;
    }

    await startAuthSession(res, user, false);

    await writeAuthAuditLog({
      action: "auth.login.success",
      actorUserId: user.id,
      description: formatAuditMetadata({
        outcome: "success",
        identifierKind,
        role: user.role,
      }),
      entityType: "AuthSession",
      entityId: user.id,
      ipAddress,
    });

    res.status(200).json({
      message: "Login successful",
      user: sanitizeUser(user),
    });
  } catch (error) {
    logger.error("Login error:", error);
    res.status(500).json({ message: "Failed to login" });
  }
};

export const logout = async (req: Request, res: Response): Promise<void> => {
  const refreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE] as string | undefined;
  const ipAddress = getRequestIpAddress(req);

  try {
    const storedToken = refreshToken
      ? await prisma.refreshToken.findUnique({
          where: { token: hashToken(refreshToken) },
          select: { userId: true },
        })
      : null;

    if (refreshToken) {
      await prisma.refreshToken.deleteMany({
        where: { token: hashToken(refreshToken) },
      });
    }

    clearAuthCookies(res);
    await writeAuthAuditLog({
      action: "auth.logout",
      actorUserId: storedToken?.userId,
      description: formatAuditMetadata({ outcome: "logout" }),
      entityType: "AuthSession",
      entityId: storedToken?.userId,
      ipAddress,
    });
    res.status(200).json({ message: "Logout successful" });
  } catch (error) {
    logger.error("Logout error:", error);
    res.status(500).json({ message: "Failed to logout" });
  }
};

export const me = async (req: Request, res: Response): Promise<void> => {
  if (!req.user?.userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    const user = await findActiveUserForSession(req.user.userId);

    if (!user) {
      res.status(404).json({ message: "User not found" });
      return;
    }

    res.status(200).json({ user: sanitizeUser(user, req.user.sso) });
  } catch (error) {
    logger.error("Me error:", error);
    res.status(500).json({ message: "Failed to fetch current user" });
  }
};

export const session = async (req: Request, res: Response): Promise<void> => {
  const accessToken = req.cookies?.[ACCESS_TOKEN_COOKIE] as string | undefined;
  const refreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE] as string | undefined;

  try {
    if (accessToken) {
      try {
        const decoded = jwt.verify(accessToken, getAccessSecret()) as AuthTokenPayload;
        if (decoded.userId && isSessionMethodAllowed(decoded)) {
          const user = await findActiveUserForSession(decoded.userId);
          if (user?.isActive && isCurrentCredentialVersion(decoded.credentialVersion, user.credentialVersion)) {
            res.status(200).json({ user: sanitizeUser(user, decoded.sso) });
            return;
          }
        }
      } catch {
        // Fall through to the refresh-token path below.
      }
    }

    if (!refreshToken) {
      clearAuthCookies(res);
      res.status(200).json({ user: null });
      return;
    }

    let decodedRefreshToken: AuthTokenPayload;
    try {
      decodedRefreshToken = jwt.verify(refreshToken, getRefreshSecret()) as AuthTokenPayload;
    } catch {
      clearAuthCookies(res);
      res.status(200).json({ user: null });
      return;
    }

    const hashedRefreshToken = hashToken(refreshToken);
    const storedToken = await prisma.refreshToken.findUnique({
      where: { token: hashedRefreshToken },
    });

    if (storedToken?.userId === decodedRefreshToken.userId && storedToken.rotatedAt &&
        isConcurrentRefresh(storedToken.rotatedAt)) {
      sendRefreshConflict(res);
      return;
    }

    if (storedToken?.rotatedAt) {
      res.status(200).json({ user: null });
      return;
    }

    if (
      !storedToken ||
      storedToken.expiresAt.getTime() < Date.now() ||
      storedToken.userId !== decodedRefreshToken.userId
    ) {
      if (storedToken) {
        await prisma.refreshToken.deleteMany({ where: { token: hashedRefreshToken } });
      }
      clearAuthCookies(res);
      res.status(200).json({ user: null });
      return;
    }

    const user = await findActiveUserForSession(decodedRefreshToken.userId);
    if (!user?.isActive || !isSessionMethodAllowed(decodedRefreshToken) ||
        !isCurrentCredentialVersion(decodedRefreshToken.credentialVersion, user.credentialVersion)) {
      await prisma.refreshToken.deleteMany({ where: { token: hashedRefreshToken } });
      clearAuthCookies(res);
      res.status(200).json({ user: null });
      return;
    }

    // Renew access only. Do not rotate refresh here — concurrent dashboard API
    // calls may also hit /api/auth/refresh and racing token rotation logs users out.
    const newAccessToken = createAccessToken(user, decodedRefreshToken.sso === true);
    res.cookie(ACCESS_TOKEN_COOKIE, newAccessToken, buildCookieOptions(ACCESS_TOKEN_MAX_AGE_MS));
    res.status(200).json({ user: sanitizeUser(user, decodedRefreshToken.sso) });
  } catch (error) {
    logger.error("Session error:", error);
    res.status(500).json({ message: "Failed to check session" });
  }
};

export const refresh = async (req: Request, res: Response): Promise<void> => {
  const refreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE] as string | undefined;

  if (!refreshToken) {
    res.status(401).json({ message: "Refresh token missing" });
    return;
  }

  let decoded: AuthTokenPayload;
  try {
    decoded = jwt.verify(refreshToken, getRefreshSecret()) as AuthTokenPayload;
  } catch {
    clearAuthCookies(res);
    res.status(401).json({ message: "Invalid or expired refresh token" });
    return;
  }

  try {
    const hashedRefreshToken = hashToken(refreshToken);
    const outcome = await prisma.$transaction(async (tx) => {
      // Serialize refresh and reuse checks for the same account.
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${decoded.userId} FOR UPDATE`;
      const user = await findActiveUserForSession(decoded.userId, tx);
      if (!user?.isActive || !isSessionMethodAllowed(decoded) ||
          !isCurrentCredentialVersion(decoded.credentialVersion, user.credentialVersion)) {
        return { kind: "invalid" } as const;
      }

      const storedToken = await tx.refreshToken.findUnique({ where: { token: hashedRefreshToken } });
      const now = new Date();
      if (!storedToken || storedToken.userId !== user.id || storedToken.expiresAt <= now) {
        return { kind: "invalid" } as const;
      }

      if (storedToken.rotatedAt) {
        if (isConcurrentRefresh(storedToken.rotatedAt, now.getTime())) return { kind: "busy" } as const;
        await tx.refreshToken.deleteMany({ where: { userId: user.id } });
        return { kind: "reuse" } as const;
      }

      const nextRefreshToken = createRefreshToken(user, decoded.sso === true);
      const claimed = await tx.refreshToken.updateMany({
        where: { token: hashedRefreshToken, rotatedAt: null },
        data: { rotatedAt: now },
      });
      if (claimed.count === 0) return { kind: "invalid" } as const;
      await tx.refreshToken.create({
        data: {
          token: hashToken(nextRefreshToken),
          userId: user.id,
          expiresAt: new Date(now.getTime() + REFRESH_TOKEN_MAX_AGE_MS),
        },
      });

      return { kind: "rotated", user, nextRefreshToken } as const;
    });

    if (outcome.kind === "busy") {
      sendRefreshConflict(res);
      return;
    }
    if (outcome.kind === "reuse") {
      await writeAuthAuditLog({
        action: "auth.refresh.reuse-detected",
        actorUserId: decoded.userId,
        description: formatAuditMetadata({ outcome: "revoked_all" }),
        entityType: "User",
        entityId: decoded.userId,
        ipAddress: getRequestIpAddress(req),
      });
    }
    if (outcome.kind !== "rotated") {
      clearAuthCookies(res);
      res.status(401).json({ message: "Invalid refresh token" });
      return;
    }

    setAuthCookies(res, createAccessToken(outcome.user, decoded.sso === true), outcome.nextRefreshToken);
    res.status(200).json({ message: "Token refreshed", user: sanitizeUser(outcome.user, decoded.sso) });
  } catch {
    res.status(500).json({ message: "Failed to refresh session" });
  }
};

import { logger } from "../lib/logger";
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(8).max(128),
  newPassword: z.string().min(12).max(72).refine(
    (value) => value === value.trim() && Buffer.byteLength(value, "utf8") <= 72
  ),
}).strict();

/** เปลี่ยนรหัสของบัญชีตนเองโดยยืนยันรหัสเดิมและยกเลิก session ทุกเครื่อง */
export const changePassword = async (req: Request, res: Response): Promise<void> => {
  if (rejectPasswordLogin(res)) return;
  const userId = req.user?.userId;
  if (!userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "รหัสใหม่ต้องมีอย่างน้อย 12 ตัวอักษรและไม่เกิน 72 ไบต์ โดยไม่มีช่องว่างที่ต้นหรือท้าย" });
    return;
  }
  const { currentPassword, newPassword } = parsed.data;

  try {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user?.isActive || !isCurrentCredentialVersion(req.user?.credentialVersion, user.credentialVersion)) {
      res.status(401).json({ message: "กรุณาเข้าสู่ระบบอีกครั้ง" });
      return;
    }
    if (!(await bcrypt.compare(currentPassword, user.password))) {
      res.status(400).json({ message: "รหัสผ่านปัจจุบันไม่ถูกต้อง" });
      return;
    }
    if (await bcrypt.compare(newPassword, user.password)) {
      res.status(400).json({ message: "กรุณาเลือกรหัสผ่านใหม่ที่ต่างจากเดิม" });
      return;
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    const changed = await prisma.$transaction((tx) => replaceAccountCredential(tx, {
      userId,
      expectedVersion: user.credentialVersion,
      passwordHash,
      ipAddress: getRequestIpAddress(req),
    }));
    if (!changed) {
      res.status(409).json({ message: "สถานะบัญชีเปลี่ยนแล้ว กรุณาเข้าสู่ระบบใหม่" });
      return;
    }
    clearAuthCookies(res);
    res.status(200).json({ message: "ตั้งรหัสผ่านใหม่แล้ว กรุณาเข้าสู่ระบบอีกครั้ง" });
  } catch {
    res.status(500).json({ message: "ไม่สามารถเปลี่ยนรหัสผ่านได้" });
  }
};
