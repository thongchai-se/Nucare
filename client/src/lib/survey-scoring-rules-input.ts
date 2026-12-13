import { z } from "zod";
import type { SurveyScoreBand } from "@/types/survey";

export type ScoreBandInput = { min: string; max: string; label: string; riskLevel: SurveyScoreBand["riskLevel"] };

const scoreBound = z.string().trim().regex(/^-?\d+$/).transform(Number).pipe(z.number().int().min(-2147483648).max(2147483647));
const scoreBandInputSchema = z.object({
  min: scoreBound,
  max: scoreBound,
  label: z.string().trim().min(1).max(120),
  riskLevel: z.enum(["NORMAL", "MEDIUM", "HIGH"]),
});

/** ตรวจช่วงคะแนนก่อนเผยแพร่และเรียงตามคะแนนเริ่มต้น */
export function buildSurveyScoreBands(rows: readonly ScoreBandInput[]):
  { bands: SurveyScoreBand[] } | { error: string; index: number } {
  const bands: { band: SurveyScoreBand; index: number }[] = [];
  for (const [index, row] of rows.entries()) {
    const parsed = scoreBandInputSchema.safeParse(row);
    if (!parsed.success) return { error: "กรอกคะแนนเริ่มต้น คะแนนสิ้นสุด และชื่อผลให้ครบ", index };
    if (parsed.data.min > parsed.data.max) return { error: "คะแนนสิ้นสุดต้องไม่น้อยกว่าคะแนนเริ่มต้น", index };
    bands.push({ band: parsed.data, index });
  }
  bands.sort((a, b) => a.band.min - b.band.min);
  for (let index = 1; index < bands.length; index++) {
    if (bands[index].band.min <= bands[index - 1].band.max) {
      return { error: `ช่วงนี้ทับกับช่วงที่ ${bands[index - 1].index + 1}`, index: bands[index].index };
    }
  }
  return { bands: bands.map(({ band }) => band) };
}

/** หาเวอร์ชันที่เลขสูงสุดจากรายการสรุป (ไม่ขึ้นกับลำดับในอาร์เรย์); รายการว่างคืน null — O(n) */
export function pickLatestVersion<T extends { version: number }>(versions: readonly T[]): T | null {
  let latest: T | null = null;
  for (const item of versions) {
    if (latest === null || item.version > latest.version) {
      latest = item;
    }
  }
  return latest;
}
