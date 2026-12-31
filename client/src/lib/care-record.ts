export type CareActivityType = "COUNSELING" | "REHABILITATION";
export type CareProgress = "BETTER" | "SAME" | "WORSE";

export const CARE_ACTIVITY_LABELS: Record<CareActivityType, string> = {
  COUNSELING: "ให้คำปรึกษา",
  REHABILITATION: "กิจกรรมฟื้นฟู",
};

export const CARE_PROGRESS_LABELS: Record<CareProgress, string> = {
  BETTER: "ดีขึ้น",
  SAME: "คงเดิม",
  WORSE: "แย่ลง",
};
