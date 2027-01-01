const SNOOZE_MS = 7 * 86_400_000;
const keyOf = (scope: string, evaluationId: string) => `nucare:evaluation-snooze:${scope}:${evaluationId}`;

/** จำว่าผู้ใช้ปิดแบบประเมินนี้ไว้ก่อน เบราว์เซอร์ที่ไม่ให้เก็บข้อมูลจะถามใหม่เมื่อเปิดหน้าอีกครั้ง */
export function snoozeEvaluation(scope: string, evaluationId: string, now = Date.now()): void {
  try {
    window.localStorage.setItem(keyOf(scope, evaluationId), String(now + SNOOZE_MS));
  } catch {
    // เก็บไม่ได้ก็ยังปิดกล่องของหน้านี้ตามปกติ
  }
}

/** ยังอยู่ในช่วง 7 วันหลังผู้ใช้ปิดแบบประเมินนี้ */
export function isEvaluationSnoozed(scope: string, evaluationId: string, now = Date.now()): boolean {
  try {
    return Number(window.localStorage.getItem(keyOf(scope, evaluationId))) > now;
  } catch {
    return false;
  }
}
