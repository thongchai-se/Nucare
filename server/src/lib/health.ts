export const DEFAULT_DB_HEALTH_TIMEOUT_MS = 2000;

export type DatabaseHealthResult = {
  ok: boolean;
  latencyMs: number;
  timedOut?: boolean;
};

/** ตรวจความพร้อมของฐานข้อมูลพร้อมจำกัดเวลาไม่ให้ค้างนานเกินกำหนด */
export async function checkDatabaseHealth(
  pingDb: () => Promise<unknown>,
  timeoutMs: number = DEFAULT_DB_HEALTH_TIMEOUT_MS
): Promise<DatabaseHealthResult> {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  try {
    await Promise.race([
      pingDb(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          reject(new Error("Database health check timed out"));
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);

    return {
      ok: true,
      latencyMs: Date.now() - started,
    };
  } catch {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      ...(timedOut ? { timedOut: true } : {}),
    };
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
