import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

type RequestContextStore = {
  requestId: string;
};

const requestContextStorage = new AsyncLocalStorage<RequestContextStore>();

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMPACT_UUID_PATTERN = /^[0-9a-f]{32}$/i;

/** ตรวจว่าค่า X-Request-Id มีรูปแบบ UUID ที่ปลอดภัยหรือไม่ */
export function isValidRequestId(value: string | undefined | null): boolean {
  if (!value) {
    return false;
  }
  const trimmed = value.trim();
  return UUID_PATTERN.test(trimmed) || COMPACT_UUID_PATTERN.test(trimmed);
}

/** คืน requestId จาก header ถ้าถูกต้อง มิฉะนั้นสร้าง UUID ใหม่ */
export function resolveRequestId(rawHeader: string | undefined | null): string {
  if (rawHeader && isValidRequestId(rawHeader)) {
    return rawHeader.trim();
  }
  return randomUUID();
}

/** รัน callback ภายใต้บริบท requestId ของคำขอปัจจุบัน */
export function runWithRequestContext<T>(requestId: string, callback: () => T): T {
  return requestContextStorage.run({ requestId }, callback);
}

/** อ่าน requestId ปัจจุบันจาก AsyncLocalStorage (ถ้ามี) */
export function getCurrentRequestId(): string | undefined {
  return requestContextStorage.getStore()?.requestId;
}
