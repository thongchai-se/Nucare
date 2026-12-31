/**
 * นิยามคอลัมน์ของแบบฟอร์ม "อาจารย์ที่ปรึกษาและนักศึกษาในความดูแล"
 * ใช้ร่วมกันทั้งตอนสร้างแบบฟอร์มและตอนอ่านไฟล์ เพื่อให้หัวตารางตรงกันเสมอ
 */

export const ROSTER_SHEET_INSTRUCTIONS = "วิธีกรอก";
export const ROSTER_SHEET_ADVISORS = "1 อาจารย์ที่ปรึกษา";
export const ROSTER_SHEET_STUDENTS = "2 นักศึกษา";
export const ROSTER_SHEET_PAIRS = "3 จับคู่ที่ปรึกษา";
export const ROSTER_TEMPLATE_FILENAME = "แบบฟอร์มนำเข้า-อาจารย์-นักศึกษา-จับคู่.xlsx";

export type AdvisorColumnKey = "title" | "name" | "email";
export type StaffColumnKey = "title" | "name" | "email" | "roles" | "officeRoom";
export type StudentColumnKey =
  | "studentId"
  | "name"
  | "studyYear"
  | "section"
  | "program"
  | "email"
  | "phone"
  | "guardianPhone"
  | "advisorEmail"
  | "advisorTitle"
  | "advisorName";

export type RosterColumn<Key extends string> = {
  key: Key;
  label: string;
  required: boolean;
  aliases: readonly string[];
  width: number;
  example: string;
  /** แสดงในแบบฟอร์มหรือไม่ (คอลัมน์แบบแผ่นเดียวรองรับตอนอ่านเท่านั้น) */
  inTemplate: boolean;
};

export const ADVISOR_COLUMNS: readonly RosterColumn<AdvisorColumnKey>[] = [
  {
    key: "title",
    label: "คำนำหน้า/ตำแหน่ง",
    required: false,
    aliases: ["คำนำหน้า", "ตำแหน่ง", "ตำแหน่งวิชาการ", "title"],
    width: 18,
    example: "ผศ.ดร.",
    inTemplate: true,
  },
  {
    key: "name",
    label: "ชื่อ-นามสกุล",
    required: true,
    aliases: ["ชื่อ-สกุล", "ชื่อ", "ชื่ออาจารย์", "ชื่ออาจารย์ที่ปรึกษา", "name", "fullname"],
    width: 30,
    example: "สมใจ ตัวอย่าง",
    inTemplate: true,
  },
  {
    key: "email",
    label: "อีเมล",
    required: true,
    aliases: ["email", "e-mail", "อีเมลอาจารย์", "อีเมลอาจารย์ที่ปรึกษา"],
    width: 32,
    example: "somjai.t@university.ac.th",
    inTemplate: true,
  },
];

/** ตารางบุคลากร = คอลัมน์อาจารย์ + บทบาทและห้องพัก (ใช้เมื่อไฟล์ไม่มีรหัสนักศึกษา) */
export const STAFF_COLUMNS: readonly RosterColumn<StaffColumnKey>[] = [
  ...ADVISOR_COLUMNS,
  {
    key: "roles",
    label: "บทบาท",
    required: true,
    aliases: ["role", "roles", "userrole", "ตำแหน่งในระบบ"],
    width: 28,
    example: "อาจารย์ที่ปรึกษา, ผู้บริหาร",
    inTemplate: false,
  },
  {
    key: "officeRoom",
    label: "ห้องพักอาจารย์",
    required: false,
    aliases: ["ห้องพัก", "ห้องทำงาน", "officeroom", "room"],
    width: 18,
    example: "6301",
    inTemplate: false,
  },
];

export const STUDENT_COLUMNS: readonly RosterColumn<StudentColumnKey>[] = [
  {
    key: "studentId",
    label: "รหัสนักศึกษา",
    required: true,
    aliases: [
      "รหัสนิสิต",
      "รหัสประจำตัว",
      "รหัสประจำตัวนักศึกษา",
      "studentid",
      "student_id",
    ],
    width: 16,
    example: "690000001-1",
    inTemplate: true,
  },
  {
    key: "name",
    label: "ชื่อ-นามสกุล",
    required: true,
    aliases: ["ชื่อ-สกุล", "ชื่อนักศึกษา", "ชื่อนิสิต", "name", "fullname"],
    width: 30,
    example: "นางสาวใจดี ตัวอย่าง",
    inTemplate: true,
  },
  {
    key: "studyYear",
    label: "ชั้นปี",
    required: false,
    aliases: ["ชั้นปีที่", "ปี", "studyyear", "year"],
    width: 8,
    example: "1",
    inTemplate: true,
  },
  {
    key: "section",
    label: "กลุ่ม/เซค",
    required: false,
    aliases: ["กลุ่ม", "เซค", "section", "sec", "group"],
    width: 12,
    example: "1",
    inTemplate: true,
  },
  {
    key: "program",
    label: "หลักสูตร",
    required: false,
    aliases: ["ชื่อหลักสูตร", "สาขา", "สาขาวิชา", "program", "programme", "curriculum", "major"],
    width: 28,
    example: "พยาบาลศาสตรบัณฑิต",
    inTemplate: true,
  },
  {
    key: "email",
    label: "อีเมล",
    required: false,
    aliases: ["อีเมลนักศึกษา", "email", "e-mail"],
    width: 30,
    example: "jaidee.t@kkumail.com",
    inTemplate: true,
  },
  {
    key: "phone",
    label: "เบอร์โทรศัพท์",
    required: false,
    aliases: ["เบอร์โทร", "โทรศัพท์", "เบอร์มือถือ", "phone"],
    width: 16,
    example: "0812345678",
    inTemplate: true,
  },
  {
    key: "guardianPhone",
    label: "เบอร์ผู้ปกครอง",
    required: false,
    aliases: ["เบอร์โทรผู้ปกครอง", "guardianphone"],
    width: 16,
    example: "0898765432",
    inTemplate: true,
  },
  {
    key: "advisorEmail",
    label: "อีเมลอาจารย์ที่ปรึกษา",
    required: true,
    aliases: ["อีเมลอาจารย์", "advisoremail"],
    width: 32,
    example: "somjai.t@university.ac.th",
    inTemplate: true,
  },
  {
    key: "advisorTitle",
    label: "คำนำหน้าอาจารย์",
    required: false,
    aliases: ["ตำแหน่งอาจารย์", "advisortitle"],
    width: 16,
    example: "ผศ.ดร.",
    inTemplate: false,
  },
  {
    key: "advisorName",
    label: "ชื่ออาจารย์ที่ปรึกษา",
    required: false,
    aliases: ["ชื่ออาจารย์", "ที่ปรึกษา", "อาจารย์ที่ปรึกษา", "advisorname", "advisor"],
    width: 30,
    example: "สมใจ ตัวอย่าง",
    inTemplate: false,
  },
];

/** ทำหัวตารางให้เทียบกันได้: ตัวพิมพ์เล็ก ตัดช่องว่าง ดอกจัน และขีดล่าง */
export const normalizeHeader = (value: string): string =>
  value.toLowerCase().replace(/[\s*_]+/g, "");

/** สร้างตารางค้นหา หัวตาราง -> คีย์คอลัมน์ จากชื่อจริงและชื่อเรียกอื่น */
export const buildHeaderLookup = <Key extends string>(
  columns: readonly RosterColumn<Key>[],
): Map<string, Key> => {
  const lookup = new Map<string, Key>();
  for (const column of columns) {
    for (const alias of [column.label, ...column.aliases]) {
      lookup.set(normalizeHeader(alias), column.key);
    }
  }
  return lookup;
};

const FIRST_NAME_HEADERS = new Set(["ชื่อ", "ชื่อจริง", "ชื่อตัว", "ชื่อนักศึกษา", "ชื่อนิสิต", "firstname"]);
const LAST_NAME_HEADERS = new Set(["นามสกุล", "สกุล", "นามสกุลนักศึกษา", "lastname", "surname"]);
const PREFIX_HEADERS = new Set(["คำนำหน้า", "คำนำหน้าชื่อ", "คำนำหน้านาม", "title", "prefix"]);
const STUDENT_HEADERS = buildHeaderLookup(STUDENT_COLUMNS);

/**
 * ไฟล์จากทะเบียนมักแยก คำนำหน้า ชื่อ และนามสกุล คนละคอลัมน์ รวมเป็นชื่อเต็มก่อนอ่านตามปกติ
 * แถวและคอลัมน์อื่นอยู่ที่เดิม เลขแถวในข้อความแจ้งเตือนจึงตรงกับไฟล์ คำนำหน้าของบุคลากรมีขั้นตอนรวมของตัวเองอยู่แล้ว
 */
export function joinSplitNameColumns<Cell>(rows: Cell[][], scanRows: number): (Cell | string)[][] {
  const text = (cell: Cell | undefined) => String(cell ?? "").replace(/\s+/g, " ").trim();
  for (let index = 0; index < Math.min(rows.length, scanRows); index += 1) {
    const headers = rows[index].map((cell) => normalizeHeader(text(cell)));
    const keys = headers.map((header) => STUDENT_HEADERS.get(header));
    const isStudentSheet = keys.includes("studentId");
    const last = headers.findIndex((header) => LAST_NAME_HEADERS.has(header));
    const first = last >= 0
      ? headers.findIndex((header) => FIRST_NAME_HEADERS.has(header))
      : isStudentSheet ? keys.indexOf("name") : -1;
    const prefix = isStudentSheet ? headers.findIndex((header) => PREFIX_HEADERS.has(header)) : -1;
    if (first < 0 || (last < 0 && prefix < 0)) continue;

    return rows.map((row, rowIndex) => {
      if (rowIndex < index) return row;
      const joined: (Cell | string)[] = [...row];
      if (rowIndex === index) {
        joined[first] = "ชื่อ-นามสกุล";
        if (last >= 0) joined[last] = "";
        return joined;
      }
      const given = text(row[first]);
      const title = prefix >= 0 ? text(row[prefix]) : "";
      const surname = last >= 0 ? text(row[last]) : "";
      const name = [given, surname].filter(Boolean).join(" ");
      // คำนำหน้าไทยเขียนติดชื่อ ส่วน Mr. หรือ Miss ต้องเว้นวรรค
      const gap = /[\u0E00-\u0E7F]/.test(title) ? "" : " ";
      joined[first] = name && title && !name.startsWith(title) ? `${title}${gap}${name}` : name;
      return joined;
    });
  }
  return rows;
}
