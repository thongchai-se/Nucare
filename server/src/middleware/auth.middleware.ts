import { createSecretKey, type KeyObject } from "node:crypto";
import { Role } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import { isCurrentCredentialVersion } from "../lib/account-credential";
import { requireEnv } from "../lib/env";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";
import { getAssignedRoles } from "../lib/roles";
import { isSessionMethodAllowed } from "../lib/sso";
import { writePrivilegeProbeSecurityAudit } from "../lib/security-audit-write";

export interface AuthTokenPayload extends JwtPayload {
  userId: string;
  role: Role;
  roles?: Role[];
  credentialVersion?: number;
  /** เซสชันนี้เริ่มจาก SSO จึงไม่ต้องเปลี่ยนรหัสชั่วคราว */
  sso?: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthTokenPayload;
    }
  }
}

let accessKey: { secret: string; key: KeyObject } | undefined;

/** แปลงรหัสลับเป็นคีย์ครั้งเดียว ไม่ต้องแปลงใหม่ทุกคำขอ */
const getAccessSecret = (): KeyObject => {
  const secret = requireEnv("JWT_ACCESS_SECRET");
  if (accessKey?.secret !== secret) accessKey = { secret, key: createSecretKey(Buffer.from(secret)) };
  return accessKey.key;
};

/** ตรวจ session กับสถานะรหัสล่าสุด และจำกัดสิทธิ์ของรหัสชั่วคราว */
const authenticate = (allowTemporary: boolean) => async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const token = req.cookies?.accessToken as string | undefined;

  if (!token) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  let decoded: AuthTokenPayload;
  try {
    decoded = jwt.verify(token, getAccessSecret()) as AuthTokenPayload;
  } catch (_error) {
    res.status(401).json({ message: "Invalid or expired access token" });
    return;
  }

  if (!decoded.userId || !isSessionMethodAllowed(decoded)) {
    res.status(401).json({ message: "Invalid or expired access token" });
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        role: true,
        additionalRoles: true,
        isActive: true,
        credentialVersion: true,
        mustChangePassword: true,
      },
    });

    if (!user?.isActive || !isCurrentCredentialVersion(decoded.credentialVersion, user.credentialVersion)) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }

    if (user.mustChangePassword && !decoded.sso && !allowTemporary) {
      res.status(403).json({ code: "PASSWORD_CHANGE_REQUIRED", message: "กรุณาตั้งรหัสผ่านใหม่ก่อนใช้งาน" });
      return;
    }

    const assignedRoles = getAssignedRoles(user);

    req.user = {
      ...decoded,
      userId: user.id,
      role: user.role,
      roles: assignedRoles,
    };
    next();
  } catch (error) {
    logger.error("auth.authenticate_token_error", { err: error });
    res.status(500).json({ message: "Failed to authenticate request" });
  }
};

export const authenticateToken = authenticate(false);
export const authenticateCredentialSession = authenticate(true);

export const authorizeRoles =
  (...allowedRoles: Role[]) =>
  (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }

    const assignedRoles = req.user.roles?.length ? req.user.roles : [req.user.role];

    if (!assignedRoles.some((role) => allowedRoles.includes(role))) {
      void writePrivilegeProbeSecurityAudit({ req });
      res.status(403).json({ message: "Forbidden" });
      return;
    }

    next();
  };
