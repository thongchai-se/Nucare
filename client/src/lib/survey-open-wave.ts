import type { Survey, SurveyWaveSummary } from "@/types/survey";

type SurveyWithWaves = Pick<Survey, "status" | "waves">;

/** คืนรอบที่กำลังเปิดรับคำตอบของแบบสอบถาม (ไม่นับแบบที่เก็บถาวรแล้ว) */
export function getOpenSurveyWave(survey: SurveyWithWaves): SurveyWaveSummary | null {
  if (survey.status === "ARCHIVED") return null;
  return survey.waves?.find((wave) => wave.status === "OPEN") ?? null;
}

/** นับจำนวนแบบสอบถามที่มีรอบเปิดรับคำตอบอยู่ */
export function countSurveysWithOpenWave(surveys: readonly SurveyWithWaves[]): number {
  let count = 0;
  for (const survey of surveys) {
    if (getOpenSurveyWave(survey)) count += 1;
  }
  return count;
}

/** คืนข้อความวันเวลาปิดรอบเมื่อระบุวันปิดไว้ */
export function formatOpenWaveClosesAt(
  wave: Pick<SurveyWaveSummary, "closesAt">,
  formatDateTime: (value: string | null) => string
): string | null {
  if (!wave.closesAt) return null;
  const formatted = formatDateTime(wave.closesAt).trim();
  if (!formatted || formatted === "-") return null;
  return `ปิดรับ ${formatted}`;
}
