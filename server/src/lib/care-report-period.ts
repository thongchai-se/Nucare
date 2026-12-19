import { z } from "zod";

const dayMs = 86_400_000;
const dateOnly = z.string().date();
const periodQuery = z.union([
  z.strictObject({ period: z.enum(["month", "all"]).optional() }),
  z.strictObject({ from: dateOnly, to: dateOnly }).refine(({ from, to }) => from <= to),
]);

/** คืนวันที่ปฏิทินกรุงเทพในรูป YYYY-MM-DD สำหรับรายงานและยอดรายวัน */
export function bangkokCareDate(now: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** แปลงช่วงวันที่รวมวันสิ้นสุดเป็นช่วงเวลาแบบขอบบนไม่รวม */
export function parseCareReportPeriod(query: unknown, now = new Date()) {
  const parsed = periodQuery.safeParse(query);
  if (!parsed.success) return null;
  if ("period" in parsed.data && parsed.data.period === "all") {
    return { from: null, to: null, start: null, end: null };
  }
  const currentMonth = bangkokCareDate(now).slice(0, 7);
  const nextMonth = new Date(`${currentMonth}-01T00:00:00Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const from = "from" in parsed.data ? parsed.data.from : `${currentMonth}-01`;
  const to = "to" in parsed.data
    ? parsed.data.to
    : new Date(nextMonth.getTime() - dayMs).toISOString().slice(0, 10);
  const start = new Date(`${from}T00:00:00+07:00`);
  const end = new Date(new Date(`${to}T00:00:00+07:00`).getTime() + dayMs);
  return { from, to, start, end };
}
