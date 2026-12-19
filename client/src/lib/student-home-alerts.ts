/**
 * คัดแจ้งเตือน OPEN สำหรับป๊อปอัปหน้าแรกนิสิต
 * — แสดงเฉพาะเมื่อยังมีแบบประเมินค้างทำ และจัดรายการหลายแบบได้
 */

export type StudentHomeAlertDto = {
  id: string;
  title: string;
  message: string;
  status: "OPEN" | "ACKNOWLEDGED" | "CLOSED";
  type: string;
  sourceType?: string | null;
  createdAt: string;
};

/** แบบประเมินที่ค้างทำสำหรับรายการในป๊อปอัป */
export type PendingSurveyForPopup = {
  id: string;
  title: string;
  waveId?: string;
  waveLabel?: string | null;
};

/** แจ้งเตือนจากฝ่ายพัฒนานิสิต/เปิดคลื่นเรื่องทำแบบประเมิน */
export function isAssessmentReminderAlert(alert: StudentHomeAlertDto): boolean {
  if (alert.sourceType === "StudentDevelopmentReminder" || alert.sourceType === "SurveyWave") {
    return true;
  }
  // แจ้งเตือนที่ระบุแหล่งที่มาแล้วตัดสินจากแหล่งที่มาเท่านั้น คำในข้อความใช้กับข้อมูลเก่าที่ไม่มีแหล่งที่มา
  if (alert.sourceType) return false;
  const haystack = `${alert.title} ${alert.message}`;
  return /แบบประเมิน|คัดกรอง|สุขภาพจิต/.test(haystack);
}

const byNewestFirst = (left: StudentHomeAlertDto, right: StudentHomeAlertDto): number =>
  new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();

/** รวบรวม Alert เตือนแบบประเมินที่ยัง OPEN */
export function listOpenAssessmentReminderAlerts(
  alerts: StudentHomeAlertDto[]
): StudentHomeAlertDto[] {
  return alerts
    .filter((alert) => alert.status === "OPEN" && isAssessmentReminderAlert(alert))
    .slice()
    .sort(byNewestFirst);
}

/**
 * เลือกแบบค้างทำตามนโยบายป๊อปอัป และรับทราบ Alert เดิมเมื่อทำครบทุกแบบ
 */
export function resolveAssessmentReminderPopup(input: {
  pendingSurveys: PendingSurveyForPopup[];
  alerts: StudentHomeAlertDto[];
  policy?: {
    surveyMode: "legacy" | "selected" | "off";
    reminderWaveIds: string[];
  };
}): {
  show: boolean;
  pendingSurveys: PendingSurveyForPopup[];
  alertsToAcknowledge: StudentHomeAlertDto[];
} {
  const reminderAlerts = listOpenAssessmentReminderAlerts(input.alerts);
  const pendingSurveys = input.pendingSurveys;

  if (pendingSurveys.length === 0) {
    return {
      show: false,
      pendingSurveys: [],
      alertsToAcknowledge: reminderAlerts,
    };
  }

  if (input.policy?.surveyMode === "off") {
    return { show: false, pendingSurveys: [], alertsToAcknowledge: [] };
  }

  if (input.policy?.surveyMode === "selected") {
    const waves = new Set(input.policy.reminderWaveIds);
    const selected = pendingSurveys.filter(({ waveId }) => waveId && waves.has(waveId));
    return { show: selected.length > 0, pendingSurveys: selected, alertsToAcknowledge: [] };
  }

  if (reminderAlerts.length === 0) {
    return {
      show: false,
      pendingSurveys,
      alertsToAcknowledge: [],
    };
  }

  return {
    show: true,
    pendingSurveys,
    alertsToAcknowledge: [],
  };
}

/** @deprecated ใช้ resolveAssessmentReminderPopup แทน — คงไว้เพื่อความเข้ากันของเทสเก่า */
export function pickStudentAssessmentReminderPopup(
  alerts: StudentHomeAlertDto[]
): StudentHomeAlertDto | null {
  return listOpenAssessmentReminderAlerts(alerts)[0] ?? null;
}
