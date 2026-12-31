/** บทบาทบุคลากรที่นำเข้าได้ (ตรงกับ managedStaffRoleValues ฝั่งเซิร์ฟเวอร์) */
export type ImportStaffRole =
  "ADMIN" | "EXECUTIVE" | "STUDENT_DEVELOPMENT" | "MENTAL_HEALTH" | "ADVISOR";

const ROLE_ORDER: ImportStaffRole[] = [
  "ADMIN",
  "EXECUTIVE",
  "STUDENT_DEVELOPMENT",
  "MENTAL_HEALTH",
  "ADVISOR",
];

export const STAFF_ROLE_LABEL: Record<ImportStaffRole, string> = {
  ADMIN: "ผู้ดูแลระบบ",
  EXECUTIVE: "ผู้บริหาร",
  STUDENT_DEVELOPMENT: "งานพัฒนานักศึกษา",
  MENTAL_HEALTH: "ทีมสุขภาพจิต / ผู้เชี่ยวชาญ",
  ADVISOR: "อาจารย์ที่ปรึกษา",
};

const ROLE_ALIASES: Record<ImportStaffRole, string[]> = {
  ADMIN: ["admin", "administrator", "ผู้ดูแลระบบ", "แอดมิน"],
  EXECUTIVE: ["executive", "ผู้บริหาร"],
  STUDENT_DEVELOPMENT: ["studentdevelopment", "ฝ่ายพัฒนานักศึกษา", "งานพัฒนานักศึกษา"],
  MENTAL_HEALTH: [
    "mentalhealth",
    "ทีมสุขภาพจิต",
    "ผู้เชี่ยวชาญ",
    "ทีมสุขภาพจิต/ผู้เชี่ยวชาญ",
    "counselor",
    "counsellor",
  ],
  ADVISOR: [
    "advisor",
    "adviser",
    "instructor",
    "lecturer",
    "อาจารย์ที่ปรึกษา",
    "อาจารย์",
    "อาจารย์ผู้สอน",
  ],
};

const normalizeAlias = (value: string) =>
  value.toLowerCase().replace(/[\s_-]+/g, "");

const aliasLookup = new Map<string, ImportStaffRole>();
for (const role of ROLE_ORDER) {
  for (const alias of [role, STAFF_ROLE_LABEL[role], ...ROLE_ALIASES[role]]) {
    aliasLookup.set(normalizeAlias(alias), role);
  }
}

/**
 * แปลงช่องบทบาท เช่น "อาจารย์ที่ปรึกษา, ผู้บริหาร" เป็นรายการบทบาท
 * — คั่นได้ด้วย , ; | หรือ / — คืน null เมื่อมีคำที่ไม่รู้จักหรือว่าง
 */
export const parseStaffRoles = (raw: string): ImportStaffRole[] | null => {
  const whole = aliasLookup.get(normalizeAlias(raw));
  if (whole) return [whole];

  const tokens = raw
    .split(/[|;,/]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length === 0) return null;

  const roles = new Set<ImportStaffRole>();
  for (const token of tokens) {
    const role = aliasLookup.get(normalizeAlias(token));
    if (!role) return null;
    roles.add(role);
  }
  return ROLE_ORDER.filter((role) => roles.has(role));
};
