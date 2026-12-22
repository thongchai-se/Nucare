type EvaluationWindow = { status: "DRAFT" | "PUBLISHED" | "CLOSED"; opensAt: Date | null; closesAt: Date | null };

/** คำนวณสถานะจากเวลาฝั่งเซิร์ฟเวอร์ โดยให้เวลาเปิดรวมอยู่ในช่วงและเวลาเลิกไม่รวม */
export function resolveEvaluationStatus(evaluation: EvaluationWindow, now: Date): "DRAFT" | "SCHEDULED" | "OPEN" | "CLOSED" {
  if (evaluation.status !== "PUBLISHED") return evaluation.status;
  if (evaluation.closesAt && evaluation.closesAt <= now) return "CLOSED";
  return !evaluation.opensAt || evaluation.opensAt > now ? "SCHEDULED" : "OPEN";
}
