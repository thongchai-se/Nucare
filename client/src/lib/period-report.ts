import { CARE_COVERAGE_LABEL, CARE_COVERAGE_NOTE, careCoveragePercent, careCoverageText, type CareCoverage } from "./care-coverage";
import { CARE_PROGRESS_LABELS } from "./care-record";
import { REFERRAL_TARGET_LABEL } from "./referral-labels";
import type { ReportDocument } from "./report-export";
import { RISK_LABELS } from "./risk-labels";

export type PeriodKind = "month" | "term" | "year";

/** ตัวเลือกช่วงเวลาจากเซิร์ฟเวอร์ เรียงจากใหม่ไปเก่า ตัวแรกคือช่วงปัจจุบัน */
export type PeriodOptions = Record<PeriodKind, Array<{ value: string; label: string }>>;

export type PeriodCounts = {
  screened: number; normal: number; medium: number; high: number;
  opened: number; waiting: number; inCare: number; closed: number;
  followUps: number; hospitalReferrals: number; consultations: number;
  learningIssues: number;
};

export type PeriodReport = {
  generatedAt: string;
  label: string;
  from: string;
  to: string;
  overall: PeriodCounts;
  /** ตัวชี้วัด OKR 08 ของช่วงและขอบเขตที่เลือก */
  careCoverage: CareCoverage;
  targets: { counselingCenter: number; studentDevelopment: number };
  /** จำนวนคนตามอาการที่ผู้เชี่ยวชาญบันทึกครั้งล่าสุดของช่วง ไม่มีในเซิร์ฟเวอร์รุ่นเดิม */
  progress?: { better: number; same: number; worse: number };
  byStudyYear: Array<PeriodCounts & { studyYear: number | null }>;
  byProgram?: Array<PeriodCounts & { program: string | null }>;
  byGroup?: Array<PeriodCounts & { studyYear: number | null; section: string | null }>;
  /** หลักสูตรที่เลือกดูได้ */
  programs?: string[];
  months: Array<{ month: string; label: string; screenings: number; highRisk: number; referrals: number; consultations: number; learningIssues: number }>;
};

export const PERIOD_KIND_LABELS: Record<PeriodKind, string> = { month: "รายเดือน", term: "รายภาคเรียน", year: "รายปีการศึกษา" };

/** หัวข้อของรายงาน เรียงตามที่แสดงในตาราง ไฟล์ และหน้าพิมพ์ */
export const PERIOD_FIELDS: ReadonlyArray<{ key: keyof PeriodCounts; label: string; unit: "คน" | "เคส" | "ครั้ง" }> = [
  { key: "screened", label: "ประเมินแล้ว", unit: "คน" },
  { key: "normal", label: RISK_LABELS.normal, unit: "คน" },
  { key: "medium", label: RISK_LABELS.medium, unit: "คน" },
  { key: "high", label: RISK_LABELS.high, unit: "คน" },
  { key: "opened", label: "เคสที่เปิด", unit: "เคส" },
  { key: "waiting", label: "รอรับเรื่อง", unit: "เคส" },
  { key: "inCare", label: "กำลังดูแล", unit: "เคส" },
  { key: "closed", label: "ปิดแล้ว", unit: "เคส" },
  { key: "followUps", label: "ติดตามผล", unit: "ครั้ง" },
  { key: "hospitalReferrals", label: "ส่งต่อโรงพยาบาล", unit: "ครั้ง" },
  { key: "consultations", label: "ขอปรึกษาอาจารย์", unit: "ครั้ง" },
  { key: "learningIssues", label: "ปัญหาการเรียน/ฝึก", unit: "คน" },
];

const formatDate = (value: string | Date): string =>
  new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" }).format(new Date(value));

const bangkokDate = (time: number): string => new Date(time + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

export const studyYearLabel = (studyYear: number | null): string => (studyYear === null ? "ไม่ระบุชั้นปี" : `ปี ${studyYear}`);

/** วันที่ในช่วงรายงาน วันสุดท้ายคือวันก่อนเวลาจบ */
export const periodDates = ({ from, to }: Pick<PeriodReport, "from" | "to">): string =>
  `${formatDate(from)} – ${formatDate(new Date(new Date(to).getTime() - 1))}`;

/** จัดรายงานตามช่วงเวลาให้พร้อมทำไฟล์และพิมพ์ */
export function periodReportDocument(report: PeriodReport, scope: string): ReportDocument {
  const { better = 0, same = 0, worse = 0 } = report.progress ?? {};
  const progress = {
    title: "ความก้าวหน้าของผู้รับการดูแล", columns: ["อาการเทียบกับครั้งก่อน", "จำนวน (คน)"],
    rows: better + same + worse === 0 ? [] : [[CARE_PROGRESS_LABELS.BETTER, better], [CARE_PROGRESS_LABELS.SAME, same], [CARE_PROGRESS_LABELS.WORSE, worse]],
  };
  const breakdown = (title: string, column: string, rows: Array<PeriodCounts & { label: string }>) => ({
    title, columns: [column, ...PERIOD_FIELDS.map(({ label }) => label)],
    rows: [
      ...rows.map((row) => [row.label, ...PERIOD_FIELDS.map(({ key }) => row[key])]),
      ...(rows.length > 1 ? [["รวม", ...PERIOD_FIELDS.map(({ key }) => report.overall[key])]] : []),
    ],
  });
  const programs = report.byProgram ?? [];
  const groups = report.byGroup ?? [];
  const tables = [
    {
      title: "สรุป", columns: ["รายการ", "จำนวน", "หน่วย"],
      rows: [
        [`OKR 08 ${CARE_COVERAGE_LABEL}`, careCoveragePercent(report.careCoverage), careCoverageText(report.careCoverage)],
        ...PERIOD_FIELDS.map(({ key, label, unit }) => [label, report.overall[key], unit]),
        [`เคสที่ส่งถึง${REFERRAL_TARGET_LABEL.COUNSELING_CENTER}`, report.targets.counselingCenter, "เคส"],
        [`เคสที่ส่งถึง${REFERRAL_TARGET_LABEL.STUDENT_DEVELOPMENT}`, report.targets.studentDevelopment, "เคส"],
      ],
    },
    breakdown("แยกชั้นปี", "ชั้นปี", report.byStudyYear.map((row) => ({ ...row, label: studyYearLabel(row.studyYear) }))),
    ...(programs.some(({ program }) => program)
      ? [breakdown("แยกหลักสูตร", "หลักสูตร", programs.map((row) => ({ ...row, label: row.program ?? "ไม่ระบุหลักสูตร" })))] : []),
    ...(groups.some(({ section }) => section)
      ? [breakdown("แยกกลุ่ม", "กลุ่ม", groups.map((row) => ({ ...row, label: `${studyYearLabel(row.studyYear)} · ${row.section ? `เซค ${row.section}` : "ไม่ระบุเซค"}` })))] : []),
    ...(report.months.length > 1 ? [{
      title: "แยกเดือน", columns: ["เดือน", "ประเมิน (ครั้ง)", "ผลเสี่ยงสูง (ครั้ง)", "เคสที่เปิด", "ขอปรึกษาอาจารย์", "ปัญหาการเรียน/ฝึก (ครั้ง)"],
      rows: report.months.map((row) => [row.label, row.screenings, row.highRisk, row.referrals, row.consultations, row.learningIssues]),
    }] : []),
  ];
  return {
    title: `รายงาน NU CARE ${report.label}`,
    notes: [
      `${scope} · ${periodDates(report)} · ออกรายงาน ${formatDate(report.generatedAt)}`,
      "สถานะเคส ชั้นปี หลักสูตร และกลุ่มเป็นข้อมูล ณ วันที่ออกรายงาน",
      `OKR 08 ${CARE_COVERAGE_NOTE}`,
    ],
    filename: `nucare-report-${bangkokDate(new Date(report.from).getTime())}-${bangkokDate(new Date(report.to).getTime() - 1)}`,
    tables: [...tables, ...(progress.rows.length ? [progress] : [])],
  };
}
