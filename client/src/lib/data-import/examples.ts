import { academicYearAt, STUDY_YEAR_OPTIONS } from "@/lib/study-year";
import {
  ROSTER_SHEET_ADVISORS,
  ROSTER_SHEET_INSTRUCTIONS,
  ROSTER_SHEET_PAIRS,
  ROSTER_SHEET_STUDENTS,
  ROSTER_TEMPLATE_FILENAME,
} from "./columns";

/* แบบฟอร์มและตัวอย่างไฟล์นำเข้า 3 ขั้น โครงเดียวกับไฟล์ที่คณะใช้ (ข้อมูลตัวอย่างเป็นข้อมูลสมมติทั้งหมด)
   ใช้ทั้งแสดงผลแบบหน้า Excel และสร้างไฟล์ .xlsx ให้ดาวน์โหลด */

export type ExampleColumn = {
  label: string;
  required?: boolean;
  /** ความกว้างบนหน้าเว็บ (พิกเซล) และในไฟล์ (หน่วยของ Excel) */
  width: number;
  excelWidth: number;
  align?: "left" | "center";
  bold?: boolean;
  /** เก็บเป็นตัวเลข คอลัมน์อื่นเก็บเป็นข้อความเพื่อไม่ให้เลข 0 นำหน้าหาย */
  numeric?: boolean;
  /** เขียนเฉพาะแถวแรกของตาราง จึงไม่ตีเส้นคั่นระหว่างแถว */
  groupLabel?: boolean;
};

/** ตารางหนึ่งตารางในชีต ชีตเดียวมีได้หลายตาราง คั่นด้วยแถวว่าง */
type ExampleTable = { title?: string; rows: string[][] };

export type ExampleSheet = {
  name: string;
  columns: ExampleColumn[];
  tables: ExampleTable[];
  /** จำนวนแถวว่างของแต่ละตารางในแบบฟอร์มเปล่า */
  blankTables: { title?: string; rowCount: number }[];
  /** ชีตข้อความ (วิธีกรอก) แสดงบรรทัดละแถวในคอลัมน์ A */
  notes?: string[];
};

export type SheetLine =
  | { kind: "title"; text: string }
  | { kind: "header" }
  | { kind: "gap" }
  | { kind: "row"; cells: string[]; first: boolean; last: boolean };

export const IMPORT_INSTRUCTIONS: string[] = [
  "แบบฟอร์มนำเข้าอาจารย์ที่ปรึกษา นักศึกษา และการจับคู่",
  "",
  "นำเข้าทีละขั้นตามลำดับ ใช้ไฟล์นี้ไฟล์เดียวได้ทุกขั้น ระบบเลือกชีตที่ตรงกับขั้นให้เอง",
  `1. ชีต “${ROSTER_SHEET_ADVISORS}”: อาจารย์ 1 คนต่อ 1 แถว ใช้อีเมลมหาวิทยาลัยที่ใช้เข้าสู่ระบบ SSO (ไม่ใช้อีเมลส่วนตัว)`,
  "   คอลัมน์บทบาทเว้นว่างได้ (ถือเป็นอาจารย์ที่ปรึกษา) ถ้ามีหลายบทบาทให้คั่นด้วยจุลภาค เช่น อาจารย์ที่ปรึกษา, ผู้บริหาร",
  `2. ชีต “${ROSTER_SHEET_STUDENTS}”: นักศึกษา 1 คนต่อ 1 แถว รหัสนักศึกษาใช้รูปแบบ 690000001-1 หรือ 6900000011`,
  "   ชั้นปีและกลุ่ม/เซคเว้นว่างได้ ระบบคิดชั้นปีจากรหัสและใส่กลุ่มเป็น 1 ให้คนใหม่ คนที่ซ้ำชั้นหรือย้ายมาให้กรอกชั้นปีจริง แยกเป็นหลายชีตได้ (เช่น ชีตละชั้นปี) ถ้าหัวตารางเหมือนกัน",
  `3. ชีต “${ROSTER_SHEET_PAIRS}”: หนึ่งตารางต่ออาจารย์ 1 คน ใส่ชื่ออาจารย์ที่แถวแรก แถวถัดไปเว้นว่างได้ รหัสนักศึกษาและชื่ออาจารย์ต้องตรงกับชีต 1 และ 2`,
  "ช่องที่มี * ต้องกรอก ข้อมูลที่มีในระบบอยู่แล้วจะถูกอัปเดต ไม่สร้างซ้ำ",
  "รหัสนักศึกษาและอีเมลอาจารย์ใช้ผูกบัญชีเมื่อเข้าสู่ระบบครั้งแรก จึงต้องตรงกับข้อมูลของมหาวิทยาลัย",
  "แถวที่ไม่ได้กรอกเว้นไว้ได้ ถ้าแถวไม่พอให้แทรกแถวเพิ่มในตารางนั้น",
];

const ACADEMIC_YEAR = academicYearAt(new Date());
const studentTitle = (year: number) =>
  `รายชื่อนักศึกษาหลักสูตรพยาบาลศาสตรบัณฑิต ชั้นปีที่ ${year}  ประจำปีการศึกษา ${ACADEMIC_YEAR}`;
const ADVISOR_TITLE = `รายชื่ออาจารย์ที่ปรึกษา  หลักสูตรพยาบาลศาสตรบัณฑิต  ประจำปีการศึกษา ${ACADEMIC_YEAR}`;
const PAIR_TITLE = `รายชื่อนักศึกษาที่อยู่ในความดูแลของอาจารย์ที่ปรึกษา  ประจำปีการศึกษา ${ACADEMIC_YEAR}`;

export type ImportStepKey = "staff" | "students" | "pairs";

export const STEP_SHEETS: Record<ImportStepKey, ExampleSheet> = {
  staff: {
    name: ROSTER_SHEET_ADVISORS,
    columns: [
      { label: "ลำดับ", width: 56, excelWidth: 8.6, align: "center", numeric: true },
      { label: "คำนำหน้า/ตำแหน่ง", width: 130, excelWidth: 23.6, align: "center" },
      { label: "ชื่อ-นามสกุล", required: true, width: 190, excelWidth: 36.6 },
      { label: "อีเมล", required: true, width: 210, excelWidth: 32.6 },
      { label: "บทบาท", width: 250, excelWidth: 42.6, align: "center" },
      { label: "ห้องพักอาจารย์", width: 200, excelWidth: 58.6, align: "center", bold: true },
    ],
    tables: [{
      title: ADVISOR_TITLE,
      rows: [
        ["1", "ผศ.ดร.", "สมใจ ตัวอย่าง", "somjai.t@university.ac.th", "อาจารย์ที่ปรึกษา, Counselor", "6301"],
        ["2", "อ.", "มานะ สมมติ", "mana.s@university.ac.th", "อาจารย์ที่ปรึกษา", "6302"],
        ["3", "รศ.", "วิไล ใจงาม", "wilai.j@university.ac.th", "อาจารย์ที่ปรึกษา, ผู้บริหาร", "ห้องรองคณบดี"],
      ],
    }],
    blankTables: [{ title: ADVISOR_TITLE, rowCount: 80 }],
  },
  students: {
    name: ROSTER_SHEET_STUDENTS,
    columns: [
      { label: "ลำดับ", width: 56, excelWidth: 8.6, align: "center", numeric: true },
      { label: "รหัสนักศึกษา", required: true, width: 120, excelWidth: 20.6, align: "center" },
      { label: "ชื่อ-นามสกุล", required: true, width: 200, excelWidth: 42.6 },
      { label: "ชั้นปี", width: 64, excelWidth: 9.6, align: "center", numeric: true },
      { label: "กลุ่ม/เซค", width: 80, excelWidth: 13.6, align: "center" },
      { label: "อีเมล", width: 190, excelWidth: 32.6 },
      { label: "เบอร์โทรศัพท์", width: 120, excelWidth: 20.6, align: "center" },
      { label: "เบอร์ผู้ปกครอง", width: 120, excelWidth: 20.6, align: "center" },
    ],
    tables: [
      { title: studentTitle(1), rows: [
        ["1", "690000001-1", "นางสาวใจดี ตัวอย่าง", "1", "1", "jaidee.t@kkumail.com", "081-2345678", "089-8765432"],
        ["2", "690000002-2", "นายมีสุข ทดลอง", "1", "", "", "", ""],
      ] },
      { title: studentTitle(2), rows: [
        ["1", "680000003-3", "นางสาวพรทิพย์ สมมติ", "2", "", "", "", ""],
      ] },
      { title: studentTitle(3), rows: [
        ["1", "670000004-4", "นายกล้า ตัวอย่าง", "3", "", "", "063-4567890", ""],
      ] },
    ],
    // ปี 1-4 มีที่พอสำหรับวางรายชื่อทั้งชั้นปี ปี 5 ขึ้นไปมีไม่กี่คน
    blankTables: STUDY_YEAR_OPTIONS.map((year) => ({ title: studentTitle(year), rowCount: year <= 4 ? 250 : 15 })),
  },
  pairs: {
    name: ROSTER_SHEET_PAIRS,
    columns: [
      { label: "ชื่ออาจารย์ที่ปรึกษา", width: 220, excelWidth: 42.6, bold: true, groupLabel: true },
      { label: "รหัสประจำตัว", width: 120, excelWidth: 20.6, align: "center" },
      { label: "ชั้นปี", width: 64, excelWidth: 9.6, align: "center", numeric: true },
      { label: "ชื่อนักศึกษา", width: 220, excelWidth: 42.6 },
      { label: "เบอร์โทรศัพท์", width: 120, excelWidth: 20.6, align: "center" },
    ],
    tables: [
      { title: PAIR_TITLE, rows: [
        ["ผศ.ดร. สมใจ ตัวอย่าง", "690000001-1", "1", "นางสาวใจดี ตัวอย่าง", "081-2345678"],
        ["", "680000003-3", "2", "นางสาวพรทิพย์ สมมติ", ""],
      ] },
      { rows: [
        ["อ. มานะ สมมติ", "690000002-2", "1", "นายมีสุข ทดลอง", ""],
        ["", "670000004-4", "3", "นายกล้า ตัวอย่าง", "063-4567890"],
      ] },
    ],
    blankTables: Array.from({ length: 60 }, (_, index) => ({ title: index ? undefined : PAIR_TITLE, rowCount: 15 })),
  },
};

export const INSTRUCTION_SHEET: ExampleSheet = {
  name: ROSTER_SHEET_INSTRUCTIONS,
  columns: [{ label: "", width: 900, excelWidth: 120 }],
  tables: [],
  blankTables: [],
  notes: IMPORT_INSTRUCTIONS,
};

/** ลำดับชีตในไฟล์ เหมือนแบบฟอร์มที่ดาวน์โหลด */
export const EXAMPLE_WORKBOOK: ExampleSheet[] = [
  INSTRUCTION_SHEET,
  STEP_SHEETS.staff,
  STEP_SHEETS.students,
  STEP_SHEETS.pairs,
];

export const columnHeading = ({ label, required }: ExampleColumn): string => required ? `${label} *` : label;

/** เรียงชีตเป็นบรรทัดตามที่เห็นใน Excel: ชื่อตาราง หัวตาราง แถวข้อมูล แล้วเว้นหนึ่งแถวก่อนตารางถัดไป */
export function sheetLines(sheet: ExampleSheet, withExamples = true): SheetLine[] {
  const empty = sheet.columns.map(() => "");
  const tables: ExampleTable[] = withExamples
    ? sheet.tables
    : sheet.blankTables.map(({ title, rowCount }) => ({ title, rows: Array.from({ length: rowCount }, () => empty) }));
  return tables.flatMap(({ title, rows }, index): SheetLine[] => [
    ...(index ? [{ kind: "gap" } as const] : []),
    ...(title ? [{ kind: "title", text: title } as const] : []),
    { kind: "header" },
    ...rows.map((cells, row) => ({ kind: "row", cells, first: row === 0, last: row === rows.length - 1 }) as const),
  ]);
}

const FONT = { fontFamily: "Sarabun", fontSize: 16 };
const FRAME = { leftBorderStyle: "medium", rightBorderStyle: "medium", borderColor: "#000000" } as const;

/** เนื้อหาของไฟล์ .xlsx แยกจากการดาวน์โหลดเพื่อให้ทดสอบการอ่านกลับได้ */
export function buildImportWorkbook(withExamples: boolean) {
  return EXAMPLE_WORKBOOK.map((sheet) => {
    const columns = sheet.columns.map(({ excelWidth }) => ({ width: excelWidth }));
    if (sheet.notes) {
      return {
        sheet: sheet.name,
        columns,
        data: sheet.notes.map((line, index) => [{ value: line, ...(index === 0 ? { fontWeight: "bold" as const, fontSize: 14 } : {}) }]),
      };
    }
    return {
      sheet: sheet.name,
      columns,
      data: sheetLines(sheet, withExamples).map((line) => {
        if (line.kind === "gap") return [];
        if (line.kind === "title") {
          return [{
            value: line.text, fontFamily: "Sarabun", fontSize: 20, fontWeight: "bold" as const, height: 39,
            align: "center" as const, alignVertical: "center" as const, columnSpan: sheet.columns.length,
          }];
        }
        return sheet.columns.map((column, index) => {
          const header = line.kind === "header";
          const text = header ? columnHeading(column) : line.cells[index] ?? "";
          const numeric = Boolean(column.numeric) && !header;
          const style = {
            ...FONT, ...FRAME, height: 25.5, alignVertical: "center" as const,
            align: header ? "center" as const : column.align ?? "left" as const,
            ...(header || column.bold ? { fontWeight: "bold" as const } : {}),
            ...(header
              ? { topBorderStyle: "medium" as const, bottomBorderStyle: "thin" as const }
              : {
                  ...(line.first || !column.groupLabel ? { topBorderStyle: "thin" as const } : {}),
                  ...(line.last ? { bottomBorderStyle: "medium" as const } : column.groupLabel ? {} : { bottomBorderStyle: "thin" as const }),
                }),
            // ช่องว่างก็กำหนดเป็นข้อความ เลข 0 นำหน้าเบอร์ที่พิมพ์เพิ่มจึงไม่หาย
            ...(numeric ? {} : { format: "@" }),
          };
          if (!text) return numeric ? { ...style, type: Number } : { ...style, type: String };
          return numeric ? { ...style, type: Number, value: Number(text) } : { ...style, type: String, value: text };
        });
      }),
    };
  });
}

/** ดาวน์โหลดไฟล์ .xlsx 4 ชีต (วิธีกรอก + 3 ขั้น) แบบเปล่าหรือพร้อมข้อมูลตัวอย่าง */
export const downloadImportWorkbook = async (withExamples: boolean): Promise<void> => {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  await writeXlsxFile(buildImportWorkbook(withExamples), {}).toFile(
    withExamples ? ROSTER_TEMPLATE_FILENAME.replace("แบบฟอร์ม", "ตัวอย่าง") : ROSTER_TEMPLATE_FILENAME,
  );
};
