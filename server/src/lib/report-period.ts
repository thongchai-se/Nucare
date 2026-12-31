import { z } from "zod";
import { academicYearOf, bangkokMidnight, termStartsOf, type TermCalendar } from "./academic-calendar";
import { MAX_STUDY_YEAR, MIN_STUDY_YEAR } from "./study-year";

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const TERM_LABELS = { 1: "ภาคต้น", 2: "ภาคปลาย", 3: "ภาคฤดูร้อน" } as const;
type Term = keyof typeof TERM_LABELS;
const MONTH_OPTIONS = 24;
const YEAR_OPTIONS = 4;

const studyYear = z.string().regex(/^\d$/).transform(Number).pipe(z.number().min(MIN_STUDY_YEAR).max(MAX_STUDY_YEAR)).optional();
const scope = { studyYear, program: z.string().trim().min(1).max(120).optional() };

/** ช่วงเวลาของรายงาน เช่น month 2026-12, term 2569-1 และ year 2569 (ปีการศึกษา พ.ศ.) */
export const reportPeriodSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("month"), value: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/), ...scope }).strict(),
  z.object({ kind: z.literal("term"), value: z.string().regex(/^25[5-9]\d-[123]$/), ...scope }).strict(),
  z.object({ kind: z.literal("year"), value: z.string().regex(/^25[5-9]\d$/), ...scope }).strict(),
]);

export type ReportPeriod = z.infer<typeof reportPeriodSchema>;
export type ReportRange = { from: Date; to: Date; label: string };

/** วันที่ 1 ของเดือนตามเวลาไทย เดือนที่เกิน 12 นับต่อเป็นปีถัดไป */
const monthStart = (year: number, month: number): Date => new Date(Date.UTC(year, month - 1, 1) - BANGKOK_OFFSET_MS);

const monthLabel = (date: Date, month: "long" | "short"): string =>
  new Intl.DateTimeFormat("th-TH", { month, year: month === "long" ? "numeric" : "2-digit", timeZone: "Asia/Bangkok" }).format(date);

/** แปลงช่วงที่เลือกเป็นเวลาเริ่ม (รวม) ถึงเวลาจบ (ไม่รวม) ภาคและปีใช้วันที่ผู้ดูแลระบบตั้ง */
export function resolveReportRange({ kind, value }: Pick<ReportPeriod, "kind" | "value">, calendar: TermCalendar): ReportRange {
  if (kind === "month") {
    const [year, month] = value.split("-").map(Number);
    const from = monthStart(year, month);
    return { from, to: monthStart(year, month + 1), label: monthLabel(from, "long") };
  }
  const [academicYear, term] = value.split("-").map(Number);
  const starts = termStartsOf(calendar, academicYear);
  const edges = [starts.first, starts.second, starts.summer, termStartsOf(calendar, academicYear + 1).first].map(bangkokMidnight);
  if (kind === "year") return { from: edges[0], to: edges[3], label: `ปีการศึกษา ${academicYear}` };
  return { from: edges[term - 1], to: edges[term], label: `${TERM_LABELS[term as Term]} ปีการศึกษา ${academicYear}` };
}

type PeriodOption = { value: string; label: string };

/** ตัวเลือกช่วงเวลาจากใหม่ไปเก่า ตัวแรกคือช่วงปัจจุบัน ไม่มีภาคที่ยังไม่เริ่ม */
export function reportPeriodOptions(calendar: TermCalendar, now: Date): Record<ReportPeriod["kind"], PeriodOption[]> {
  const [year, month] = bangkokMonthKey(now).split("-").map(Number);
  const current = academicYearOf(calendar, now);
  const years = Array.from({ length: YEAR_OPTIONS }, (_, offset) => current - offset);
  return {
    month: Array.from({ length: MONTH_OPTIONS }, (_, offset) => {
      const start = monthStart(year, month - offset);
      return { value: bangkokMonthKey(start), label: monthLabel(start, "long") };
    }),
    term: years.flatMap((academicYear) => ([3, 2, 1] as const)
      .map((term) => ({ value: `${academicYear}-${term}`, label: `${TERM_LABELS[term]} ${academicYear}` }))
      .filter(({ value }) => resolveReportRange({ kind: "term", value }, calendar).from <= now)),
    year: years.map((academicYear) => ({ value: String(academicYear), label: `ปีการศึกษา ${academicYear}` })),
  };
}

/** รหัสเดือนตามเวลาไทย ใช้จัดกลุ่มรายเดือน */
export const bangkokMonthKey = (date: Date): string => new Date(date.getTime() + BANGKOK_OFFSET_MS).toISOString().slice(0, 7);

/** ทุกเดือนในช่วง เรียงจากเก่าไปใหม่ */
export function monthsInRange({ from, to }: Pick<ReportRange, "from" | "to">): Array<{ key: string; label: string }> {
  const months: Array<{ key: string; label: string }> = [];
  const [year, month] = bangkokMonthKey(from).split("-").map(Number);
  for (let offset = 0; ; offset += 1) {
    const start = monthStart(year, month + offset);
    if (start >= to) return months;
    months.push({ key: bangkokMonthKey(start), label: monthLabel(start, "short") });
  }
}
