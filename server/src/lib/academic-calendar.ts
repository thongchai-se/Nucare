import type { AcademicTermCalendar } from "@prisma/client";
import { z } from "zod";
import { prisma } from "./prisma";

const BANGKOK_OFFSET = "+07:00";
const BUDDHIST_ERA = 543;

/** วันแรกของแต่ละภาค รูปแบบ YYYY-MM-DD ภาคหนึ่งจบเมื่อภาคถัดไปเริ่ม */
export type TermStarts = { first: string; second: string; summer: string };
/** ปีที่ผู้ดูแลระบบตั้งไว้ ปีที่ไม่มีใช้ defaultTermStarts */
export type TermCalendar = ReadonlyMap<number, TermStarts>;

const isRealDate = (value: string): boolean => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};
/** วันที่ที่มีอยู่จริงในรูปแบบ YYYY-MM-DD */
export const dateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealDate, "วันที่ไม่ถูกต้อง");

export const academicYearSchema = z.string().regex(/^25[5-9]\d$/).transform(Number);
export const termStartsSchema = z.object({ first: dateOnlySchema, second: dateOnlySchema, summer: dateOnlySchema }).strict();

/** วันเริ่มภาคของปีที่ยังไม่ได้ตั้ง ใช้ 1 มิถุนายน 1 พฤศจิกายน และ 1 เมษายน */
export const defaultTermStarts = (academicYear: number): TermStarts => {
  const year = academicYear - BUDDHIST_ERA;
  return { first: `${year}-06-01`, second: `${year}-11-01`, summer: `${year + 1}-04-01` };
};

export const termStartsOf = (calendar: TermCalendar, academicYear: number): TermStarts =>
  calendar.get(academicYear) ?? defaultTermStarts(academicYear);

/** เที่ยงคืนตามเวลาไทยของวันที่ที่ระบุ */
export const bangkokMidnight = (date: string): Date => new Date(`${date}T00:00:00${BANGKOK_OFFSET}`);

/** ปีการศึกษา (พ.ศ.) ของเวลาที่ระบุ ขึ้นปีใหม่ในวันแรกของภาคต้น */
export function academicYearOf(calendar: TermCalendar, now: Date): number {
  const buddhistYear = now.getUTCFullYear() + BUDDHIST_ERA;
  return now >= bangkokMidnight(termStartsOf(calendar, buddhistYear).first) ? buddhistYear : buddhistYear - 1;
}

/** ตรวจว่าทุกภาคเรียงกันและไม่ทับกับปีก่อนหน้าหรือปีถัดไป คืนข้อความเมื่อไม่ถูกต้อง */
export function termStartsProblem(calendar: TermCalendar, academicYear: number, starts: TermStarts): string | null {
  const year = academicYear - BUDDHIST_ERA;
  if (!starts.first.startsWith(String(year))) return `ภาคต้นของปีการศึกษา ${academicYear} ต้องเริ่มใน พ.ศ. ${academicYear}`;
  if (starts.first >= starts.second) return "ภาคปลายต้องเริ่มหลังภาคต้น";
  if (starts.second >= starts.summer) return "ภาคฤดูร้อนต้องเริ่มหลังภาคปลาย";
  if (termStartsOf(calendar, academicYear - 1).summer >= starts.first) return `ภาคต้นต้องเริ่มหลังภาคฤดูร้อนของปีการศึกษา ${academicYear - 1}`;
  if (starts.summer >= termStartsOf(calendar, academicYear + 1).first) return `ภาคฤดูร้อนต้องเริ่มก่อนภาคต้นของปีการศึกษา ${academicYear + 1}`;
  return null;
}

const toDateOnly = (date: Date): string => date.toISOString().slice(0, 10);

export const toTermStarts = (row: Pick<AcademicTermCalendar, "firstStart" | "secondStart" | "summerStart">): TermStarts => ({
  first: toDateOnly(row.firstStart), second: toDateOnly(row.secondStart), summer: toDateOnly(row.summerStart),
});

/** โหลดวันเริ่มภาคของทุกปีที่ตั้งไว้ มีปีละหนึ่งแถว */
export const loadTermCalendar = async (): Promise<TermCalendar> =>
  new Map((await prisma.academicTermCalendar.findMany()).map((row) => [row.academicYear, toTermStarts(row)]));

/** บันทึกวันเริ่มภาคของหนึ่งปี */
export async function saveTermStarts(academicYear: number, { first, second, summer }: TermStarts): Promise<void> {
  const data = { firstStart: new Date(first), secondStart: new Date(second), summerStart: new Date(summer) };
  await prisma.academicTermCalendar.upsert({ where: { academicYear }, create: { academicYear, ...data }, update: data });
}
