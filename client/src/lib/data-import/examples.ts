import {
  ROSTER_SHEET_ADVISORS,
  ROSTER_SHEET_INSTRUCTIONS,
  ROSTER_SHEET_PAIRS,
  ROSTER_SHEET_STUDENTS,
  ROSTER_TEMPLATE_FILENAME,
} from "./columns";

/* แบบฟอร์มและตัวอย่างไฟล์นำเข้า 3 ขั้น (ข้อมูลตัวอย่างเป็นข้อมูลสมมติทั้งหมด)
   ใช้ทั้งแสดงผลแบบหน้า Excel และสร้างไฟล์ .xlsx ให้ดาวน์โหลด */

export type ExampleColumn = {
  label: string;
  required?: boolean;
  width: number;
  link?: boolean;
  note?: string;
};

export type ExampleSheet = {
  name: string;
  columns: ExampleColumn[];
  rows: string[][];
  /** ชีตข้อความ (วิธีกรอก) แสดงบรรทัดละแถวในคอลัมน์ A */
  notes?: string[];
};

export const IMPORT_INSTRUCTIONS: string[] = [
  "แบบฟอร์มนำเข้าอาจารย์ที่ปรึกษา นักศึกษา และการจับคู่",
  "",
  "นำเข้าทีละขั้นตามลำดับ ใช้ไฟล์นี้ไฟล์เดียวได้ทุกขั้น ระบบเลือกชีตที่ตรงกับขั้นให้เอง",
  `1. ชีต “${ROSTER_SHEET_ADVISORS}”: อาจารย์ 1 คนต่อ 1 แถว ใช้อีเมลมหาวิทยาลัยที่ใช้เข้าสู่ระบบ SSO (ไม่ใช้อีเมลส่วนตัว)`,
  "   คอลัมน์บทบาทเว้นว่างได้ (ถือเป็นอาจารย์ที่ปรึกษา) ถ้ามีหลายบทบาทให้คั่นด้วยจุลภาค เช่น อาจารย์ที่ปรึกษา, ผู้บริหาร",
  `2. ชีต “${ROSTER_SHEET_STUDENTS}”: นักศึกษา 1 คนต่อ 1 แถว รหัสนักศึกษาใช้รูปแบบ 690000001-1 หรือ 6900000011`,
  "   ชั้นปีและกลุ่ม/เซคเว้นว่างได้ ระบบคิดชั้นปีจากรหัสและใส่กลุ่มเป็น 1 ให้คนใหม่ คนที่ซ้ำชั้นหรือย้ายมาให้กรอกชั้นปีจริง (1–7) แยกเป็นหลายชีตได้ (เช่น ชีตละชั้นปี) ถ้าหัวตารางเหมือนกัน",
  `3. ชีต “${ROSTER_SHEET_PAIRS}”: นักศึกษา 1 คนต่อ 1 แถว รหัสประจำตัวและชื่ออาจารย์ต้องตรงกับชีต 1 และ 2`,
  "   ใส่ชื่ออาจารย์ที่นักศึกษาคนแรก แถวถัดไปของอาจารย์คนเดิมเว้นว่างได้ ถ้ามีอาจารย์ชื่อซ้ำกันให้เพิ่มคอลัมน์ อีเมลอาจารย์ที่ปรึกษา",
  "ห้องพักอาจารย์เว้นว่างได้ นักศึกษาในความดูแลจะเห็นห้องนี้ในข้อมูลอาจารย์ คอลัมน์ลำดับใส่ไว้ดูเองได้",
  "อาจารย์ที่ยังไม่มีอีเมลเว้นช่องไว้ได้ ระบบจะข้ามคนนั้นและนักศึกษาในความดูแลไปก่อน เติมอีเมลแล้วนำเข้าไฟล์เดิมซ้ำได้",
  "ช่องที่มี * ต้องกรอก ข้อมูลที่มีในระบบอยู่แล้วจะถูกอัปเดต ไม่สร้างซ้ำ",
  "รหัสนักศึกษาและอีเมลอาจารย์ใช้ผูกบัญชีเมื่อเข้าสู่ระบบครั้งแรก จึงต้องตรงกับข้อมูลของมหาวิทยาลัย",
];

const ADVISOR_EMAILS = [
  "somjai.t@university.ac.th",
  "mana.s@university.ac.th",
  "wilai.j@university.ac.th",
];

const PAIR_ADVISORS = ["ผศ.ดร. สมใจ ตัวอย่าง", "", "อ. มานะ สมมติ", "รศ. วิไล ใจงาม"];

const STUDENT_ROWS: string[][] = [
  [
    "690000001-1",
    "นางสาวใจดี ตัวอย่าง",
    "1",
    "1",
    "jaidee.t@kkumail.com",
    "0812345678",
    "0898765432",
  ],
  ["690000002-2", "นายมีสุข ทดลอง", "1", "1", "", "0823456789", ""],
  ["680000003-3", "นางสาวพรทิพย์ สมมติ", "2", "2", "", "", ""],
  [
    "670000004-4",
    "นายกล้า ตัวอย่าง",
    "3",
    "1",
    "kla.t@kkumail.com",
    "0634567890",
    "0645678901",
  ],
];

export type ImportStepKey = "staff" | "students" | "pairs";

export const STEP_SHEETS: Record<ImportStepKey, ExampleSheet> = {
  staff: {
    name: ROSTER_SHEET_ADVISORS,
    columns: [
      { label: "ลำดับ", width: 56 },
      { label: "คำนำหน้า/ตำแหน่ง", width: 130 },
      { label: "ชื่อ-นามสกุล", required: true, width: 170, link: true },
      { label: "อีเมล", required: true, width: 210 },
      { label: "บทบาท", width: 220 },
      { label: "ห้องพักอาจารย์", width: 120 },
    ],
    rows: [
      ["1", "ผศ.ดร.", "สมใจ ตัวอย่าง", ADVISOR_EMAILS[0], "", "6301"],
      ["2", "อ.", "มานะ สมมติ", ADVISOR_EMAILS[1], "", "6302"],
      ["3", "รศ.", "วิไล ใจงาม", ADVISOR_EMAILS[2], "อาจารย์ที่ปรึกษา, ผู้บริหาร", ""],
    ],
  },
  students: {
    name: ROSTER_SHEET_STUDENTS,
    columns: [
      { label: "ลำดับ", width: 56 },
      { label: "รหัสนักศึกษา", required: true, width: 120 },
      { label: "ชื่อ-นามสกุล", required: true, width: 200 },
      { label: "ชั้นปี", width: 64 },
      { label: "กลุ่ม/เซค", width: 80 },
      { label: "อีเมล", width: 190 },
      { label: "เบอร์โทรศัพท์", width: 110 },
      { label: "เบอร์ผู้ปกครอง", width: 120 },
    ],
    rows: STUDENT_ROWS.map((row, index) => [String(index + 1), ...row]),
  },
  pairs: {
    name: ROSTER_SHEET_PAIRS,
    columns: [
      { label: "ชื่ออาจารย์ที่ปรึกษา", required: true, width: 220, link: true },
      { label: "รหัสประจำตัว", required: true, width: 120 },
      { label: "ชั้นปี", width: 64 },
      { label: "ชื่อนักศึกษา", width: 200 },
      { label: "เบอร์โทรศัพท์", width: 110 },
    ],
    rows: STUDENT_ROWS.map(([studentId, name, studyYear, , , phone], index) => [
      PAIR_ADVISORS[index],
      studentId,
      studyYear,
      name,
      phone,
    ]),
  },
};

export const INSTRUCTION_SHEET: ExampleSheet = {
  name: ROSTER_SHEET_INSTRUCTIONS,
  columns: [{ label: "", width: 900 }],
  rows: [],
  notes: IMPORT_INSTRUCTIONS,
};

/** ลำดับชีตในไฟล์ เหมือนแบบฟอร์มที่ดาวน์โหลด */
export const EXAMPLE_WORKBOOK: ExampleSheet[] = [
  INSTRUCTION_SHEET,
  STEP_SHEETS.staff,
  STEP_SHEETS.students,
  STEP_SHEETS.pairs,
];

/**
 * ดาวน์โหลดไฟล์ .xlsx 4 ชีต (วิธีกรอก + 3 ขั้น)
 * — withExamples=false: แบบฟอร์มเปล่ามีแค่หัวตาราง / true: มีข้อมูลตัวอย่าง
 * — ทุกช่องเป็นข้อความ เพื่อเก็บเลข 0 นำหน้าเบอร์โทรและรหัส
 */
export const downloadImportWorkbook = async (
  withExamples: boolean,
): Promise<void> => {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const sheets = EXAMPLE_WORKBOOK.map((sheet) => {
    if (sheet.notes) {
      return {
        sheet: sheet.name,
        data: sheet.notes.map((line, index) => [
          {
            value: line,
            ...(index === 0
              ? { fontWeight: "bold" as const, fontSize: 14 }
              : {}),
          },
        ]),
        columns: [{ width: 120 }],
      };
    }
    return {
      sheet: sheet.name,
      data: [
        sheet.columns.map((column) => ({
          value: column.required ? `${column.label} *` : column.label,
          fontWeight: "bold" as const,
          backgroundColor: "#DCE8F5",
        })),
        ...(withExamples
          ? sheet.rows.map((row) =>
              row.map((value) => ({ value, type: String })),
            )
          : []),
      ],
      columns: sheet.columns.map((column) => ({
        width: Math.round(column.width / 7),
      })),
      stickyRowsCount: 1,
    };
  });
  await writeXlsxFile(sheets, {}).toFile(
    withExamples
      ? ROSTER_TEMPLATE_FILENAME.replace("แบบฟอร์ม", "ตัวอย่าง")
      : ROSTER_TEMPLATE_FILENAME,
  );
};
