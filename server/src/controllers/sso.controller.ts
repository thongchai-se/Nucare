import type { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { getRequestIpAddress } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { resolveAuthCookieSecure } from "../lib/auth-cookie";
import { requireEnv } from "../lib/env";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";
import { getPrimaryClientOrigin } from "../lib/request-origin";
import {
  beginSso, completeSso, getLoginOptions, resolveSsoUser, SsoError, type SsoTransaction,
} from "../lib/sso";
import { startAuthSession, writeAuthAuditLog } from "./auth.controller";

const TRANSACTION_COOKIE = "ssoTransaction";
const TRANSACTION_MAX_AGE_MS = 10 * 60 * 1000;
const TRANSACTION_PURPOSE = "sso-transaction";

const transactionCookieOptions = () => ({
  httpOnly: true, secure: resolveAuthCookieSecure(), sameSite: "lax" as const, path: "/api/auth/sso",
});

/** ปลายทางคงที่ใน origin ของระบบ ไม่รับปลายทางจากคำขอ */
const redirectToLogin = (res: Response, status: "done" | "failed" | "unavailable" | "cancelled"): void => {
  if (status !== "done") res.locals.ssoFailed = true;
  res.redirect(302, `${getPrimaryClientOrigin()}/?auth=login&sso=${status}`);
};

const readTransaction = (req: Request): SsoTransaction => {
  try {
    const { state, nonce, codeVerifier } = jwt.verify(
      req.cookies?.[TRANSACTION_COOKIE] ?? "", requireEnv("JWT_REFRESH_SECRET"),
      { algorithms: ["HS256"], audience: TRANSACTION_PURPOSE },
    ) as SsoTransaction;
    return { state, nonce, codeVerifier };
  } catch {
    throw new SsoError("state_invalid");
  }
};

/** บันทึกเฉพาะรหัสเหตุผล แล้วพากลับหน้าเข้าสู่ระบบ */
const rejectSso = async (req: Request, res: Response, error: unknown): Promise<void> => {
  const reason = error instanceof SsoError ? error.reason : "internal_error";
  if (reason === "internal_error") logger.error("sso.login_failed");
  await writeAuthAuditLog({
    action: "auth.login.failed",
    description: formatAuditMetadata({ outcome: "failed", method: "sso", reason }),
    entityType: "AuthSession",
    ipAddress: getRequestIpAddress(req),
  });
  redirectToLogin(res, reason === "cancelled" ? "cancelled"
    : reason === "provider_unavailable" || reason === "internal_error" ? "unavailable" : "failed");
};

export const loginOptions = (_req: Request, res: Response): void => {
  res.json(getLoginOptions());
};

export const startSso = async (req: Request, res: Response): Promise<void> => {
  if (!getLoginOptions().sso) {
    res.status(404).json({ message: "Not found" });
    return;
  }
  try {
    const { url, transaction } = await beginSso();
    const token = jwt.sign(transaction, requireEnv("JWT_REFRESH_SECRET"), {
      algorithm: "HS256", audience: TRANSACTION_PURPOSE, expiresIn: TRANSACTION_MAX_AGE_MS / 1000,
    });
    res.cookie(TRANSACTION_COOKIE, token, { ...transactionCookieOptions(), maxAge: TRANSACTION_MAX_AGE_MS });
    res.redirect(302, url);
  } catch (error) {
    await rejectSso(req, res, error);
  }
};

export const ssoCallback = async (req: Request, res: Response): Promise<void> => {
  if (!getLoginOptions().sso) {
    res.status(404).json({ message: "Not found" });
    return;
  }
  res.clearCookie(TRANSACTION_COOKIE, transactionCookieOptions());
  try {
    const identity = await completeSso(req.query, readTransaction(req));
    const user = await resolveSsoUser(identity, prisma);
    await startAuthSession(res, user, true);
    await writeAuthAuditLog({
      action: "auth.login.success",
      actorUserId: user.id,
      description: formatAuditMetadata({ outcome: "success", method: "sso", role: user.role }),
      entityType: "AuthSession",
      entityId: user.id,
      ipAddress: getRequestIpAddress(req),
    });
    redirectToLogin(res, "done");
  } catch (error) {
    await rejectSso(req, res, error);
  }
};
