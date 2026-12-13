import { getCurrentRequestId } from "./request-context";

export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

const REDACTED = "[REDACTED]";
const MAX_DEPTH = 5;
const MAX_STRING_LENGTH = 500;

/** คีย์ที่ห้ามบันทึกค่าจริงลง log เด็ดขาด (รหัสผ่าน, โทเค็น, เนื้อหาข้อความ, ข้อมูลสุขภาพ) */
const SENSITIVE_KEY_PATTERN =
  /^(?:password|passwd|pass|secret|token|access_?token|refresh_?token|authorization|cookie|cookies|set-cookie|api_?key|aiapikey|dsn|private_?key|encryption_?key|field_?encryption_?keys|credential|credentials|email|recipient|recipientEmail|to|phone|guardian_?phone|body|raw_?body|req_?body|text|html|message_?body|content|prompt|reply|answers|answer|health_?text|wellness_?text|symptom|symptoms|diagnosis|clinical_?note|welfare_?note|observation|chat_?message|headers)$/i;

const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const DB_URL_CREDENTIAL_PATTERN = /\b(postgres(?:ql)?:\/\/)([^/\s@]+)@/gi;
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

/** ลบข้อมูลลับและอีเมลที่อาจปนอยู่ในข้อความสตริง */
export function scrubLogString(input: string): string {
  const scrubbed = input
    .replace(BEARER_PATTERN, "Bearer [REDACTED]")
    .replace(JWT_PATTERN, "[REDACTED_JWT]")
    .replace(DB_URL_CREDENTIAL_PATTERN, "$1[REDACTED]@")
    .replace(EMAIL_PATTERN, "[REDACTED_EMAIL]");

  if (scrubbed.length <= MAX_STRING_LENGTH) {
    return scrubbed;
  }
  return `${scrubbed.slice(0, MAX_STRING_LENGTH - 1)}…`;
}

/** แปลง Error เป็นอ็อบเจกต์ปลอดภัย ไม่มี stack trace และไม่รั่วข้อมูลลับ */
export function serializeSafeError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    const out: Record<string, unknown> = {
      name: error.name || "Error",
      message: scrubLogString(error.message || "Unknown error"),
    };
    const typed = error as Error & { code?: unknown; status?: unknown; statusCode?: unknown };
    if (typeof typed.code === "string" || typeof typed.code === "number") {
      out.code = typed.code;
    }
    if (typeof typed.status === "number") {
      out.status = typed.status;
    } else if (typeof typed.statusCode === "number") {
      out.status = typed.statusCode;
    }
    return out;
  }
  if (typeof error === "string") {
    return { message: scrubLogString(error) };
  }
  return { message: "Unknown error" };
}

/** ตรวจว่าชื่อฟิลด์เป็นข้อมูลอ่อนไหวที่ต้องปกปิดหรือไม่ */
export function isSensitiveLogKey(key: string): boolean {
  const normalized = key.trim();
  if (!normalized) {
    return false;
  }
  if (SENSITIVE_KEY_PATTERN.test(normalized)) {
    return true;
  }
  const lower = normalized.toLowerCase();
  return (
    lower.includes("password") ||
    lower.includes("secret") ||
    lower.includes("token") ||
    lower.includes("cookie") ||
    lower.includes("authorization") ||
    lower.includes("apikey") ||
    lower.includes("api_key") ||
    lower.includes("encryption") ||
    lower.includes("health") && lower.includes("text")
  );
}

/** ปกปิดข้อมูลลับ/ข้อมูลสุขภาพในอ็อบเจกต์แบบวนซ้ำอย่างปลอดภัย */
export function redactLogData(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === "string") {
    return scrubLogString(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof Error) {
    return serializeSafeError(value);
  }
  if (depth >= MAX_DEPTH) {
    return "[TRUNCATED]";
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return "[CIRCULAR]";
    }
    seen.add(value);
    return value.slice(0, 50).map((item) => redactLogData(item, depth + 1, seen));
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (seen.has(obj)) {
      return "[CIRCULAR]";
    }
    seen.add(obj);
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(obj)) {
      if (val === undefined) {
        continue;
      }
      if (isSensitiveLogKey(key)) {
        out[key] = REDACTED;
        continue;
      }
      out[key] = redactLogData(val, depth + 1, seen);
    }
    return out;
  }
  return String(value);
}

/** อ่านระดับ log ที่ถูกต้องจาก env (ในโหมด test ปิดเสียงเริ่มต้นเว้นแต่ตั้ง LOG_LEVEL) */
export function resolveLogLevel(env: NodeJS.ProcessEnv = process.env): LogLevel {
  const raw = env.LOG_LEVEL?.trim().toLowerCase();
  if (raw === "debug" || raw === "info" || raw === "warn" || raw === "error" || raw === "silent") {
    return raw;
  }
  if (env.NODE_ENV === "test" || env.NODE_TEST_CONTEXT) {
    return "silent";
  }
  return "info";
}

export type LoggerOptions = {
  level?: LogLevel;
  pretty?: boolean;
  write?: (line: string, level: Exclude<LogLevel, "silent">) => void;
  getRequestId?: () => string | undefined;
  now?: () => Date;
};

export type LogFields = Record<string, unknown>;

export interface AppLogger {
  debug(msg: string, fields?: LogFields | unknown): void;
  info(msg: string, fields?: LogFields | unknown): void;
  warn(msg: string, fields?: LogFields | unknown): void;
  error(msg: string, fields?: LogFields | unknown): void;
}

const defaultWrite = (line: string, level: Exclude<LogLevel, "silent">): void => {
  const stream = level === "error" || level === "warn" ? process.stderr : process.stdout;
  stream.write(`${line}\n`);
};

const normalizeFields = (fields: LogFields | unknown): LogFields => {
  if (fields === undefined || fields === null) {
    return {};
  }
  if (fields instanceof Error) {
    return { err: serializeSafeError(fields) };
  }
  if (typeof fields === "object" && !Array.isArray(fields)) {
    return redactLogData(fields) as LogFields;
  }
  return { detail: redactLogData(fields) };
};

/** สร้าง structured logger (JSON 1 บรรทัดต่อเหตุการณ์ใน production, อ่านง่ายใน dev) */
export function createLogger(options: LoggerOptions = {}): AppLogger {
  const write = options.write ?? defaultWrite;
  const getReqId = options.getRequestId ?? getCurrentRequestId;
  const now = options.now ?? (() => new Date());

  const emit = (level: Exclude<LogLevel, "silent">, msg: string, rawFields?: LogFields | unknown): void => {
    const activeLevel = options.level ?? resolveLogLevel();
    if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[activeLevel]) {
      return;
    }

    const time = now().toISOString();
    const safeMsg = scrubLogString(msg);
    const fields = normalizeFields(rawFields);
    const explicitReqId = typeof fields.requestId === "string" ? fields.requestId : undefined;
    const requestId = explicitReqId ?? getReqId();

    const record: Record<string, unknown> = {
      level,
      time,
      msg: safeMsg,
    };
    if (requestId) {
      record.requestId = requestId;
    }
    for (const [key, value] of Object.entries(fields)) {
      if (key === "level" || key === "time" || key === "msg" || key === "requestId") {
        continue;
      }
      record[key] = value;
    }

    const pretty = options.pretty ?? process.env.NODE_ENV !== "production";
    if (pretty) {
      const { level: _l, time: _t, msg: _m, requestId: reqId, ...rest } = record;
      const reqPrefix = reqId ? ` (${String(reqId)})` : "";
      const extras = Object.keys(rest).length > 0 ? ` ${JSON.stringify(rest)}` : "";
      write(`[${time}] ${level.toUpperCase()}${reqPrefix} ${safeMsg}${extras}`, level);
      return;
    }

    write(JSON.stringify(record), level);
  };

  return {
    debug: (msg, fields) => emit("debug", msg, fields),
    info: (msg, fields) => emit("info", msg, fields),
    warn: (msg, fields) => emit("warn", msg, fields),
    error: (msg, fields) => emit("error", msg, fields),
  };
}

/** logger หลักร่วมทั้งเซิร์ฟเวอร์ */
export const logger = createLogger();
