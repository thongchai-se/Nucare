/** คะแนนที่แสดงให้บุคลากร ผล GHQ-28 เก่าที่แปลงเป็นเต็ม 28 ไม่ได้บอกว่าเป็นคะแนนรวม */
export function assessmentScoreText({ totalScore, maxScore, symptomScore }: {
  totalScore: number | null;
  maxScore: number | null;
  /** มีเฉพาะ GHQ-28 และเป็น null เมื่อแปลงไม่ได้ */
  symptomScore?: number | null;
}): string {
  if (symptomScore != null) return `${symptomScore}/28`;
  if (totalScore === null) return "—";
  return `${symptomScore === null ? "คะแนนรวม " : ""}${totalScore}${maxScore ? `/${maxScore}` : ""}`;
}
