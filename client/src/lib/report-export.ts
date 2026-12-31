import { downloadCsv, pushCsvSection } from "./csv-export";

export type ReportCell = string | number | null;
export type ReportTable = { title: string; columns: string[]; rows: ReportCell[][] };
/** รายงานหนึ่งฉบับ ใช้ข้อมูลชุดเดียวกันทั้งไฟล์ Excel ไฟล์ CSV และหน้าพิมพ์ ตัวเลขจึงตรงกันทุกแบบ */
export type ReportDocument = {
  title: string;
  notes: string[];
  filename: string;
  tables: ReportTable[];
  /** รายชื่อที่นำไปใช้ต่อ แถวแรกของไฟล์เป็นหัวคอลัมน์ ไม่มีหัวเรื่องและหมายเหตุ */
  headerFirst?: boolean;
};

/** แปลงรายงานเป็นแถว CSV แยกแต่ละตารางด้วยหัวเรื่อง */
export function reportCsvRows({ title, notes, tables, headerFirst }: ReportDocument): unknown[][] {
  if (headerFirst) return [tables[0].columns, ...tables[0].rows];
  const rows: unknown[][] = [[title], ...notes.map((note) => [note])];
  for (const table of tables) pushCsvSection(rows, table.title, table.columns, table.rows);
  return rows;
}

export const downloadReportCsv = (report: ReportDocument): void => downloadCsv(`${report.filename}.csv`, reportCsvRows(report));

/** ชื่อชีตของ Excel ยาวได้ 31 ตัวและห้ามมีเครื่องหมายบางตัว */
export const excelSheetName = (title: string): string => title.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31);

const columnWidth = (table: ReportTable, index: number): number =>
  Math.min(48, Math.max(12, ...[table.columns, ...table.rows].map((row) => String(row[index] ?? "").length + 3)));

/** สร้างไฟล์ .xlsx ตารางละหนึ่งชีต ตัวเลขเป็นตัวเลขและข้อความเป็นข้อความเสมอ เลข 0 นำหน้าจึงไม่หายและไม่ถูกอ่านเป็นสูตร */
export async function downloadReportExcel(report: ReportDocument): Promise<void> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const sheets = report.tables.map((table) => ({
    sheet: excelSheetName(table.title),
    data: [
      ...(report.headerFirst ? [] : [
        [{ value: report.title, type: String, fontWeight: "bold" as const, fontSize: 14 }],
        ...report.notes.map((note) => [{ value: note, type: String }]),
        [],
      ]),
      table.columns.map((value) => ({ value, type: String, fontWeight: "bold" as const, backgroundColor: "#DCE8F5" })),
      ...table.rows.map((row) => row.map((value) =>
        value === null ? null : typeof value === "number" ? { value, type: Number } : { value, type: String })),
    ],
    columns: table.columns.map((_, index) => ({ width: columnWidth(table, index) })),
    stickyRowsCount: report.headerFirst ? 1 : report.notes.length + 3,
  }));
  await writeXlsxFile(sheets, {}).toFile(`${report.filename}.xlsx`);
}
