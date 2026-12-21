import type { SurveyAnswerValue } from "@/types/survey";
import { getStudentSurveyKey, type StudentSurveyAnswers, type StudentSurveyItem } from "./student-survey";

const PREFIX = "nucare:survey-draft:";

const draftKey = (userId: string, survey: StudentSurveyItem) => `${PREFIX}${userId}:${getStudentSurveyKey(survey)}`;

const isAnswer = (value: unknown): value is SurveyAnswerValue =>
  typeof value === "string" || typeof value === "number"
  || (Array.isArray(value) && value.every((item) => typeof item === "string"));

/** เก็บคำตอบที่ยังไม่ส่งไว้ในแท็บนี้เท่านั้น เพราะเป็นข้อมูลสุขภาพและอาจใช้เครื่องร่วมกัน คืน false เมื่อเบราว์เซอร์ไม่ให้เก็บ */
export function saveSurveyDraft(storage: Storage, userId: string, survey: StudentSurveyItem, answers: StudentSurveyAnswers, index: number): boolean {
  try {
    if (Object.keys(answers).length) storage.setItem(draftKey(userId, survey), JSON.stringify({ answers, index }));
    else storage.removeItem(draftKey(userId, survey));
    return true;
  } catch {
    return false;
  }
}

/** อ่านคำตอบที่ทำค้างไว้ ตัดข้อที่ไม่มีในแบบปัจจุบันออก */
export function readSurveyDraft(storage: Storage, userId: string, survey: StudentSurveyItem): { answers: StudentSurveyAnswers; index: number } | null {
  try {
    const saved = JSON.parse(storage.getItem(draftKey(userId, survey)) ?? "null") as { answers?: Record<string, unknown>; index?: unknown } | null;
    if (!saved?.answers) return null;
    const answers: StudentSurveyAnswers = {};
    for (const { id } of survey.questions) {
      const value = saved.answers[id];
      if (isAnswer(value)) answers[id] = value;
    }
    if (!Object.keys(answers).length) return null;
    const index = Number.isInteger(saved.index) ? Number(saved.index) : 0;
    return { answers, index: Math.min(Math.max(index, 0), survey.questions.length - 1) };
  } catch {
    return null;
  }
}

/** ล้างคำตอบที่ค้างทั้งหมดเมื่อออกจากระบบ */
export function clearSurveyDrafts(storage: Storage): void {
  try {
    for (const key of Object.keys(storage)) if (key.startsWith(PREFIX)) storage.removeItem(key);
  } catch {
    // เบราว์เซอร์ที่ปิดการเก็บข้อมูลไม่มีคำตอบค้างให้ล้าง
  }
}
