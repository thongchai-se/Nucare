import rateLimit from "express-rate-limit";
import { Request, Response } from "express";
import { readEnv } from "../lib/env";
import { loginAttemptKey } from "../lib/login-attempt-key";
import { refreshLimitKey } from "../lib/refresh-limit-key";
import { getPrimaryClientOrigin } from "../lib/request-origin";
import { writeRateLimitSecurityAudit } from "../lib/security-audit-write";

const parsePositiveInt = (value: string | undefined, fallback: number): number => {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
};

const AUTH_WINDOW_MS = parsePositiveInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000);

type LimiterOptions = {
  keyGenerator?: (req: Request) => string;
  skip?: (req: Request) => boolean;
  skipSuccessfulRequests?: boolean;
  /** ขอบเขตสำหรับ audit security.rate-limit — ไม่ใส่ = ไม่เขียน audit */
  securityScope?: string;
};

const createLimiter = (
  windowMs: number,
  max: number,
  message: string,
  options?: LimiterOptions
) =>
  rateLimit({
    windowMs,
    max,
    keyGenerator: options?.keyGenerator,
    standardHeaders: true,
    legacyHeaders: false,
    skip: options?.skip,
    skipSuccessfulRequests: Boolean(options?.skipSuccessfulRequests),
    message: { message },
    handler: (req: Request, res: Response, _next, opts) => {
      if (options?.securityScope) {
        void writeRateLimitSecurityAudit({ req, scope: options.securityScope });
      }
      res.status(opts.statusCode).json(opts.message);
    },
  });

const createAuthLimiter = (
  max: number,
  message: string,
  options?: LimiterOptions
) => createLimiter(AUTH_WINDOW_MS, max, message, options);

const authenticatedUserKey = (req: Request): string => req.user?.userId || "authenticated-user";

export const openConsultationWriteRateLimit = createLimiter(
  60_000, 36, "ส่งคำขอเข้าห้องสนทนาบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่",
  { keyGenerator: authenticatedUserKey },
);

const isHealthCheckRequest = (req: Request): boolean =>
  req.path === "/health" ||
  req.path === "/health/ready" ||
  req.path === "/api/health" ||
  req.path === "/api/health/ready";

const isSafeReadRequest = (req: Request): boolean =>
  req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS";

export const apiRateLimit = createLimiter(
  parsePositiveInt(process.env.API_RATE_LIMIT_WINDOW_MS, 60 * 1000),
  parsePositiveInt(process.env.API_RATE_LIMIT_MAX, 300),
  "มีคำขอเข้าใช้งานระบบมากเกินไป กรุณาลองใหม่อีกครั้ง",
  { skip: isHealthCheckRequest, securityScope: "api" }
);

export const apiWriteRateLimit = createLimiter(
  parsePositiveInt(process.env.API_WRITE_RATE_LIMIT_WINDOW_MS, 60 * 1000),
  parsePositiveInt(process.env.API_WRITE_RATE_LIMIT_MAX, 60),
  "มีคำขอเปลี่ยนแปลงข้อมูลมากเกินไป กรุณาลองใหม่อีกครั้ง",
  {
    skip: (req) => isHealthCheckRequest(req) || isSafeReadRequest(req),
    securityScope: "api-write",
  }
);

const LOGIN_LIMIT_MESSAGE = "ลองเข้าสู่ระบบบ่อยเกินไป กรุณาลองใหม่อีกครั้งภายหลัง";

/** จำกัดการใส่รหัสผิดรวมต่อ IP — เพดานสูงเพราะเครือข่ายมหาวิทยาลัยใช้ IP ขาออกร่วมกัน */
export const loginIpRateLimit = createAuthLimiter(
  parsePositiveInt(process.env.AUTH_RATE_LIMIT_IP_MAX, 200),
  LOGIN_LIMIT_MESSAGE,
  { skipSuccessfulRequests: true, securityScope: "login-ip" }
);

/** จำกัด SSO ที่ล้มเหลวต่อ IP การเข้าสู่ระบบสำเร็จไม่ถูกนับ */
export const ssoRateLimit = rateLimit({
  windowMs: AUTH_WINDOW_MS,
  max: parsePositiveInt(process.env.AUTH_RATE_LIMIT_IP_MAX, 200),
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode < 400 && !res.locals.ssoFailed,
  handler: (req: Request, res: Response) => {
    void writeRateLimitSecurityAudit({ req, scope: "login-ip" });
    res.redirect(302, `${getPrimaryClientOrigin()}/?auth=login&sso=limited`);
  },
});

/** จำกัดการใส่รหัสผิดต่อบัญชีจาก IP เดียวกัน — คนหนึ่งพิมพ์ผิดไม่กระทบคนอื่นในเครือข่าย */
export const loginRateLimit = createAuthLimiter(
  parsePositiveInt(process.env.AUTH_RATE_LIMIT_MAX, 10),
  LOGIN_LIMIT_MESSAGE,
  {
    keyGenerator: (req) => loginAttemptKey(req.ip, req.body),
    skipSuccessfulRequests: true,
    securityScope: "login",
  }
);

/** จำกัดการเดารหัสเดิมตอนเปลี่ยนรหัสผ่าน นับตามบัญชีที่ล็อกอินอยู่ */
export const changePasswordRateLimit = createAuthLimiter(
  parsePositiveInt(process.env.AUTH_RATE_LIMIT_MAX, 10),
  LOGIN_LIMIT_MESSAGE,
  {
    keyGenerator: authenticatedUserKey,
    skipSuccessfulRequests: true,
    securityScope: "login",
  }
);

/** จำกัดการต่ออายุเซสชันต่อบัญชี คำขอที่ token ไม่ถูกต้องนับตาม IP */
export const refreshRateLimit = createAuthLimiter(
  60,
  "คำขอต่ออายุเซสชันมากเกินไป กรุณาลองใหม่อีกครั้ง",
  {
    keyGenerator: (req) => refreshLimitKey(req.ip, req.cookies?.refreshToken, readEnv("JWT_REFRESH_SECRET")),
    securityScope: "refresh",
  }
);

export const assessmentSubmitRateLimit = createLimiter(
  parsePositiveInt(process.env.ASSESSMENT_RATE_LIMIT_WINDOW_MS, 60 * 60 * 1000),
  parsePositiveInt(process.env.ASSESSMENT_RATE_LIMIT_MAX, 30),
  "คุณส่งแบบประเมินบ่อยเกินไป กรุณาลองใหม่ภายหลัง",
  { keyGenerator: authenticatedUserKey }
);

export const surveySubmitRateLimit = createLimiter(
  parsePositiveInt(process.env.SURVEY_RATE_LIMIT_WINDOW_MS, 60 * 60 * 1000),
  parsePositiveInt(process.env.SURVEY_RATE_LIMIT_MAX, 60),
  "ส่งแบบสอบถามบ่อยเกินไป กรุณาลองใหม่ภายหลัง",
  { keyGenerator: authenticatedUserKey }
);

/** นับตาม IP เพราะยังไม่ล็อกอิน เพดานสูงพอให้ทั้งคณะกดพร้อมกันบนเครือข่ายเดียว */
export const consentRateLimit = createLimiter(
  parsePositiveInt(process.env.CONSENT_RATE_LIMIT_WINDOW_MS, 60 * 60 * 1000),
  parsePositiveInt(process.env.CONSENT_RATE_LIMIT_MAX, 2000),
  "บันทึกความยินยอมบ่อยเกินไป กรุณาลองใหม่ภายหลัง"
);

export const consultationRequestRateLimit = createLimiter(
  parsePositiveInt(process.env.CONSULTATION_REQUEST_RATE_LIMIT_WINDOW_MS, 60 * 60 * 1000),
  parsePositiveInt(process.env.CONSULTATION_REQUEST_RATE_LIMIT_MAX, 10),
  "คุณส่งคำขอรับคำปรึกษาบ่อยเกินไป กรุณาลองใหม่ภายหลัง",
  { keyGenerator: authenticatedUserKey }
);

export const privacyRequestRateLimit = createLimiter(
  60 * 60 * 1000,
  10,
  "คุณส่งคำขอบ่อยเกินไป กรุณาลองใหม่ภายหลัง",
  { keyGenerator: authenticatedUserKey }
);

/** กันการกดส่งอีเมลประกาศซ้ำถี่จนผู้รับได้หลายฉบับ */
export const emailBlastRateLimit = createLimiter(
  60 * 60 * 1000,
  10,
  "ส่งอีเมลประกาศบ่อยเกินไป กรุณาลองใหม่ภายหลัง",
  { keyGenerator: authenticatedUserKey }
);

export const studentChatRateLimit = createLimiter(
  parsePositiveInt(process.env.STUDENT_CHAT_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000),
  parsePositiveInt(process.env.STUDENT_CHAT_RATE_LIMIT_MAX, 40),
  "คุณส่งข้อความแชทบ่อยเกินไป กรุณาพักสักครู่แล้วลองใหม่",
  { keyGenerator: authenticatedUserKey }
);
