import { z } from "zod";
import type { ActiveStudentSurveyResponse } from "./student-dashboard";
import type { StudentFacingSurvey, Survey, SurveyAnswerValue, SurveyQuestion } from "../types/survey";

export type StudentSurveyItem = Survey | StudentFacingSurvey;
export type StudentSurveyAnswers = Partial<Record<string, SurveyAnswerValue>>;

export const STUDENT_ASSESSMENT_PATH = "/student/assessment";

/** บอกก่อนตอบว่าใครเห็นผล ต้องตรงกับหน้าความยินยอมและสิทธิ์ฝั่งเซิร์ฟเวอร์ */
export const SURVEY_AUDIENCE_NOTICE = "อาจารย์ที่ปรึกษาและงานพัฒนานักศึกษาเห็นผลพร้อมชื่อของคุณ เพื่อติดต่อช่วยเหลือเมื่อจำเป็น";

/** หลังส่ง บอกว่าอาจมีคนติดต่อ โดยไม่บอกระดับผล */
export const FOLLOW_UP_NOTICE = "อาจารย์ที่ปรึกษาหรืองานพัฒนานักศึกษาอาจติดต่อเพื่อพูดคุยกับคุณ";

const surveyDeadlineFormat = new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Bangkok",
});

/** แสดงกำหนดปิดรับของรอบตามเวลาไทยเมื่อมีวันที่ที่อ่านได้ */
export function getSurveyClosesAtLabel(survey: StudentSurveyItem): string | null {
  if (!("closesAt" in survey) || !survey.closesAt) return null;
  const date = new Date(survey.closesAt);
  return Number.isNaN(date.getTime()) ? null : surveyDeadlineFormat.format(date);
}

export const getStudentSurveyKey = (survey: { id: string; waveId?: string }) => survey.waveId || survey.id;

export const getStudentSurveyHref = (survey: { id: string; waveId?: string }) =>
  `${STUDENT_ASSESSMENT_PATH}/take/${encodeURIComponent(getStudentSurveyKey(survey))}`;

/** API เดิมอาจส่งแบบประเมินเดี่ยว หรือคืนแบบที่ทำแล้วใน surveys เมื่อครบทุกแบบ */
export const getPendingStudentSurveys = ({ hasSubmitted, surveys, survey }: ActiveStudentSurveyResponse) =>
  hasSubmitted ? [] : surveys ?? (survey ? [survey] : []);

/** เลือกเฉพาะรอบที่ยังเปิดให้ผู้ใช้ตอบตามลิงก์ที่กด */
export function resolvePendingStudentSurvey(data: ActiveStudentSurveyResponse, key: string): StudentSurveyItem | null {
  return getPendingStudentSurveys(data).find((survey) => getStudentSurveyKey(survey) === key) ?? null;
}

export function hasStudentSurveyAnswer(value: SurveyAnswerValue | undefined) {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return value !== undefined;
}

function getAnswerSchema(question: SurveyQuestion): z.ZodType<SurveyAnswerValue> {
  switch (question.type) {
    case "TEXT":
      return z.string().trim().max(2000);
    case "TEXTAREA":
      return z.string().trim().max(8000);
    case "SINGLE_CHOICE":
    case "MULTIPLE_CHOICE": {
      const options = new Set(question.options.map(({ value }) => value));
      const option = z.string().refine((value) => options.has(value));
      return question.type === "SINGLE_CHOICE"
        ? option
        : z.array(option).refine((values) => new Set(values).size === values.length);
    }
    case "SCALE":
      return z.number().int().min(question.minValue ?? 1).max(question.maxValue ?? 5);
    case "NUMBER": {
      let schema = z.number();
      if (question.minValue != null) schema = schema.min(question.minValue);
      if (question.maxValue != null) schema = schema.max(question.maxValue);
      return schema;
    }
    case "DATE":
      return z.string().date();
  }
}

type SurveySubmissionAnswer = { questionId: string; value: SurveyAnswerValue; retainAnswer?: true };

type StudentSurveySubmission =
  | { payload: { waveId?: string; answers: SurveySubmissionAnswer[] } }
  | { issue: { index: number | null; message: string } };

/** ตรวจคำตอบทุกข้อก่อนส่ง รวมถึงข้อที่อยู่นอกหน้าปัจจุบัน แล้วส่งเฉพาะข้อในรอบนี้ */
export function prepareStudentSurveySubmission(
  survey: StudentSurveyItem,
  answers: StudentSurveyAnswers
): StudentSurveySubmission {
  const entries: SurveySubmissionAnswer[] = [];
  for (const [index, question] of survey.questions.entries()) {
    const value = answers[question.id];
    if (!hasStudentSurveyAnswer(value)) {
      if (question.isRequired) return { issue: { index, message: "กรุณาตอบข้อนี้ก่อนส่งแบบสอบถาม" } };
      continue;
    }

    const parsed = getAnswerSchema(question).safeParse(value);
    if (!parsed.success) return { issue: { index, message: "กรุณาตรวจสอบรูปแบบหรือช่วงของคำตอบข้อนี้" } };
    entries.push({ questionId: question.id, value: parsed.data, ...(question.retainAnswer ? { retainAnswer: true } : {}) });
  }

  if (!entries.length) return { issue: { index: null, message: "กรุณาตอบอย่างน้อย 1 ข้อก่อนส่งแบบสอบถาม" } };
  return { payload: { ...("waveId" in survey && survey.waveId ? { waveId: survey.waveId } : {}), answers: entries } };
}
