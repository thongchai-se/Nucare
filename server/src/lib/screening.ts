import {
  AssessmentInstrument,
  RiskLevel,
  type Prisma,
} from "@prisma/client";
import { recordHelpRequest, recordHighRiskScreening, recordMediumRiskScreening } from "./high-risk-screening-notify";

export const getRiskLevelForAssessment = (
  instrument: AssessmentInstrument,
  totalScore: number
): RiskLevel => {
  if (instrument === AssessmentInstrument.Q8) {
    return totalScore >= 1 ? RiskLevel.HIGH : RiskLevel.NORMAL;
  }

  if (instrument === AssessmentInstrument.Q9) {
    if (totalScore >= 10) {
      return RiskLevel.HIGH;
    }
    if (totalScore >= 5) {
      return RiskLevel.MEDIUM;
    }
    return RiskLevel.NORMAL;
  }

  if (instrument === AssessmentInstrument.Q2) {
    return totalScore >= 1 ? RiskLevel.MEDIUM : RiskLevel.NORMAL;
  }

  if (instrument === AssessmentInstrument.ST5) {
    return totalScore >= 8 ? RiskLevel.MEDIUM : RiskLevel.NORMAL;
  }

  return RiskLevel.NORMAL;
};

export const shouldEscalateToAdvancedAssessment = (
  instrument: AssessmentInstrument,
  totalScore: number
): boolean => {
  if (instrument === AssessmentInstrument.Q2) {
    return totalScore >= 1;
  }

  if (instrument === AssessmentInstrument.ST5) {
    return totalScore >= 5;
  }

  return false;
};

/** บันทึกผลและแจ้งเตือนในธุรกรรมเดียว แล้วคืนงานส่งอีเมลหลัง commit */
export const createScreeningAlerts = async (
  tx: Prisma.TransactionClient,
  assessmentId: string,
  studentId: string,
  totalScore: number,
  instrument: AssessmentInstrument
) => {
  const source = { studentId, sourceType: "StudentAssessment", sourceId: assessmentId } as const;
  if (instrument === AssessmentInstrument.Q9 && totalScore >= 5 && totalScore <= 9) {
    return (await recordMediumRiskScreening(source, tx)).sendEmail;
  }

  if (
    (instrument === AssessmentInstrument.Q9 && totalScore >= 10) ||
    (instrument === AssessmentInstrument.Q8 && totalScore >= 1)
  ) {
    // แจ้งที่ปรึกษา (อีเมล+ในแอป) — ไม่สร้างคิว MH อัตโนมัติ
    return (await recordHighRiskScreening(source, tx)).sendEmail;
  }
};

/**
 * สร้างแจ้งเตือนทีมจากผลแบบสอบถาม (GHQ/custom) — ข้อความกลาง ๆ ไม่ระบุเหตุผลคัดเลือกกลุ่ม
 */
export const createSurveyScreeningAlerts = async (tx: Prisma.TransactionClient, input: {
  studentId: string;
  responseId: string;
  riskLevel: RiskLevel;
  urgent?: boolean;
  helpRequested?: boolean;
}): Promise<(() => Promise<void>) | undefined> => {
  const source = { studentId: input.studentId, sourceType: "SurveyResponse", sourceId: input.responseId } as const;
  const emails: (() => Promise<void>)[] = [];
  if (input.riskLevel === RiskLevel.MEDIUM) emails.push((await recordMediumRiskScreening(source, tx)).sendEmail);
  if (input.riskLevel === RiskLevel.HIGH) emails.push((await recordHighRiskScreening(source, tx, new Date(), input.urgent)).sendEmail);
  if (input.helpRequested) emails.push(await recordHelpRequest(input, tx));
  if (!emails.length) return undefined;
  return async () => {
    await Promise.all(emails.map((send) => send()));
  };
};
