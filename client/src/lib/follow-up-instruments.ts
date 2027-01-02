import type { SurveyInstrumentCode } from "@/types/survey";

const FOLLOW_UP_LABELS = { ST5: "ST-5", Q2: "2Q", Q9: "9Q", Q8: "8Q" } as const;

type FollowUpLabel = (typeof FOLLOW_UP_LABELS)[keyof typeof FOLLOW_UP_LABELS];

/** ชื่อย่อของแบบที่ระบบให้ทำต่อจากผล คืน null สำหรับแบบทั่วไปและ GHQ-28 */
export const getFollowUpInstrumentLabel = (code: SurveyInstrumentCode | undefined): FollowUpLabel | null =>
  code && code in FOLLOW_UP_LABELS ? FOLLOW_UP_LABELS[code as keyof typeof FOLLOW_UP_LABELS] : null;
