import { Prisma } from "@prisma/client";
import { getFieldEncryption, isEncryptedField } from "./field-encryption";

/** ฟิลด์ข้อความที่เข้ารหัสได้โดยไม่กระทบตัวกรองฝั่งฐานข้อมูล ห้ามใช้ฟิลด์เหล่านี้ใน where หรือ orderBy */
export const encryptedFields = {
  AssessmentAnswer: ["answerValue"],
  CareRecord: ["topic", "action", "outcome"],
  SpecializedCareRecord: ["summary", "interventionPlan", "confidentialNotes"],
  CaseReferral: ["reason", "studentRequestNote", "staffNote", "closedReason", "advisorMessage", "carePlanGoal"],
  CaseFollowUp: ["symptoms", "issue", "outcome", "note"],
  StaffConsultationMessage: ["body"],
  CarePlanStep: ["title", "result"],
  EmergencyCase: ["summary"],
  BehaviorRecord: ["details"],
  LearningIssue: ["details", "resolutionNote"],
  LearningPlanStep: ["title", "result"],
  DataCorrectionRequest: ["reason", "reviewReason"],
  ErasureRequest: ["reason", "reviewReason"],
  ConsultationRequest: ["topic", "note", "advisorNote"],
  ConsultationScheduleOffer: ["note"],
  MentalHealthAppointment: ["note"],
  MentalHealthScheduleOffer: ["note"],
  ServiceEvaluationResponse: ["comment"],
  EphemeralChatMessage: ["body"],
  OpenConsultationMessage: ["body"],
  StudentChatMemory: ["summary", "lastTopic"],
  Alert: ["message", "resolutionNote"],
  IntegrationSetting: ["value"],
} as const satisfies Partial<Record<Prisma.ModelName, readonly string[]>>;

/**
 * คะแนนที่เข้ารหัส ฐานข้อมูลเก็บตัวเลขในคอลัมน์เดิมไม่ได้ จึงเก็บ ciphertext ในคอลัมน์คู่และล้างคอลัมน์เดิมเป็นค่า blank
 * โค้ดที่เรียก Prisma ยังอ่านและเขียนคอลัมน์เดิมตามปกติ แต่ห้ามกรอง เรียง หรือรวมค่าในฐานข้อมูล
 */
export const encryptedNumbers = {
  SurveyResponse: { totalScore: { column: "totalScoreEnc", blank: null }, scorePercent: { column: "scorePercentEnc", blank: null } },
  StudentAssessment: { totalScore: { column: "totalScoreEnc", blank: 0 } },
  AssessmentAnswer: { score: { column: "scoreEnc", blank: 0 } },
} as const satisfies Partial<Record<Prisma.ModelName, Record<string, { column: string; blank: 0 | null }>>>;

/** ค่า JSON ที่เข้ารหัส ทั้งค่าหรือเฉพาะ key ที่ระบุ key อื่นยังใช้เป็นตัวกรองในฐานข้อมูลได้ */
export const encryptedJson = {
  SurveyAnswer: { value: true, reviewSnapshot: ["labels"] },
  SurveyResponse: { scoringSnapshot: ["resultLabel", "symptomCount"] },
} as const satisfies Partial<Record<Prisma.ModelName, Record<string, true | readonly string[]>>>;

const fieldsByModel: Partial<Record<string, readonly string[]>> = encryptedFields;
const numbersByModel: Partial<Record<string, Record<string, { column: string; blank: 0 | null }>>> = encryptedNumbers;
const jsonByModel: Partial<Record<string, Record<string, true | readonly string[]>>> = encryptedJson;
/** ความยาวเท่ากันทุกค่า ความยาว ciphertext จึงไม่บอกจำนวนหลักของคะแนน */
const NUMBER_WIDTH = 6;
const relationsByModel = new Map(Prisma.dmmf.datamodel.models.map((model) => [
  model.name,
  new Map(model.fields.filter((field) => field.kind === "object").map((field) => [field.name, field.type])),
]));
const dataWrites = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn"]);
type Encryption = ReturnType<typeof getFieldEncryption>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function mapRecords(value: unknown, map: (row: Record<string, unknown>) => unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => isRecord(item) ? map(item) : item);
  return isRecord(value) ? map(value) : value;
}

/** เข้ารหัสคะแนน เว้นช่องว่างหน้าให้ยาวเท่ากัน Number() อ่านกลับได้ตรง */
export const encryptNumber = (value: number, encryption: Encryption): string =>
  encryption.encrypt(String(value).padStart(NUMBER_WIDTH));

/** เข้ารหัสค่า JSON ทั้งค่าหรือเฉพาะ key ค่าว่างและคำสั่งพิเศษของ Prisma คงเดิม */
export function encryptJson(value: unknown, keys: true | readonly string[], encryption: Encryption): unknown {
  if (value === null || value === undefined || value === Prisma.DbNull || value === Prisma.JsonNull) return value;
  if (keys === true) return encryption.encrypt(JSON.stringify(value));
  if (!isRecord(value)) return value;
  const next = { ...value };
  for (const key of keys) {
    if (key in next) next[key] = encryptJson(next[key], true, encryption);
  }
  return next;
}

function decryptJson(value: unknown, keys: true | readonly string[], encryption: Encryption): unknown {
  if (keys === true) return typeof value === "string" && isEncryptedField(value) ? JSON.parse(encryption.decrypt(value)) : value;
  if (!isRecord(value)) return value;
  const next = { ...value };
  for (const key of keys) {
    if (key in next) next[key] = decryptJson(next[key], true, encryption);
  }
  return next;
}

/** ขอคอลัมน์คู่เพิ่มเมื่อผู้เรียกเลือกคะแนน โดยไม่แก้ select ของผู้เรียกซึ่งอาจใช้ร่วมกันหลายที่ */
function selectEncryptedNumbers(model: string, args: Record<string, unknown>): Record<string, unknown> {
  const next = { ...args };
  for (const kind of ["select", "include"] as const) {
    const selection = args[kind];
    if (!isRecord(selection)) continue;
    const changed = { ...selection };
    for (const [field, { column }] of Object.entries(numbersByModel[model] ?? {})) {
      if (selection[field] === true) changed[column] = true;
    }
    for (const [field, relatedModel] of relationsByModel.get(model) ?? []) {
      const nested = selection[field];
      if (isRecord(nested)) changed[field] = selectEncryptedNumbers(relatedModel, nested);
    }
    next[kind] = changed;
  }
  return next;
}

/** เดินเฉพาะ data ของ nested writes เพื่อคง where และคำสั่งเชื่อม relation */
function encryptData(model: string, value: unknown, encryption: Encryption): unknown {
  return mapRecords(value, (data) => {
    const next = { ...data };
    for (const field of fieldsByModel[model] ?? []) {
      const input = data[field];
      if (typeof input === "string") next[field] = encryption.encrypt(input);
      if (isRecord(input) && typeof input.set === "string") {
        next[field] = { ...input, set: encryption.encrypt(input.set) };
      }
    }
    // ไม่มีกุญแจให้เก็บคะแนนและ JSON ในคอลัมน์เดิมตามปกติ
    if (encryption.enabled) {
      for (const [field, { column, blank }] of Object.entries(numbersByModel[model] ?? {})) {
        const input = isRecord(data[field]) && "set" in data[field] ? data[field].set : data[field];
        if (input === undefined) continue;
        if (input !== null && typeof input !== "number") throw new Error(`${model}.${field} is encrypted and only accepts a number`);
        next[field] = blank;
        next[column] = input === null ? null : encryptNumber(input, encryption);
      }
      for (const [field, keys] of Object.entries(jsonByModel[model] ?? {})) {
        if (field in data) next[field] = encryptJson(data[field], keys, encryption);
      }
    }
    for (const [field, relatedModel] of relationsByModel.get(model) ?? []) {
      const operations = data[field];
      if (!isRecord(operations)) continue;
      const nested = { ...operations };
      for (const op of ["create", "update"] as const) {
        if (!(op in operations)) continue;
        nested[op] = mapRecords(operations[op], (entry) =>
          op === "update" && "data" in entry
            ? { ...entry, data: encryptData(relatedModel, entry.data, encryption) }
            : encryptData(relatedModel, entry, encryption));
      }
      for (const op of ["createMany", "updateMany", "upsert", "connectOrCreate"] as const) {
        if (!(op in operations)) continue;
        nested[op] = mapRecords(operations[op], (entry) => {
          const changed = { ...entry };
          for (const name of ["data", "create", "update"] as const) {
            if (name in entry) changed[name] = encryptData(relatedModel, entry[name], encryption);
          }
          return changed;
        });
      }
      next[field] = nested;
    }
    return next;
  });
}

/** ถอดรหัสผลลัพธ์และ relation ที่ Prisma คืนมาจาก include หรือ select */
function decryptResult(model: string, value: unknown, encryption: Encryption): void {
  const rows = Array.isArray(value) ? value : [value];
  for (const row of rows) {
    if (!isRecord(row)) continue;
    for (const field of fieldsByModel[model] ?? []) {
      const stored = row[field];
      if (typeof stored === "string") row[field] = encryption.decrypt(stored);
    }
    for (const [field, { column }] of Object.entries(numbersByModel[model] ?? {})) {
      // แถวเดิมที่ยังไม่เข้ารหัสไม่มีค่าในคอลัมน์คู่ ใช้คอลัมน์เดิมต่อได้
      if (typeof row[column] === "string") row[field] = Number(encryption.decrypt(row[column]));
      delete row[column];
    }
    for (const [field, keys] of Object.entries(jsonByModel[model] ?? {})) {
      if (row[field] != null) row[field] = decryptJson(row[field], keys, encryption);
    }
    for (const [field, relatedModel] of relationsByModel.get(model) ?? []) {
      if (row[field] != null) decryptResult(relatedModel, row[field], encryption);
    }
  }
}

/** ใช้ query hook เดียวกับข้อมูลที่อ่านหรือเขียนผ่าน Prisma รวมถึง transactions */
export const fieldEncryptionExtension = Prisma.defineExtension({
  name: "field-encryption",
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const encryption = getFieldEncryption();
        if (dataWrites.has(operation) && "data" in args) {
          args.data = encryptData(model, args.data, encryption) as typeof args.data;
        } else if (operation === "upsert") {
          // ชนิดรวมของทุก model ใหญ่เกินที่ TypeScript แสดงได้ จึงอ่านเป็นข้อมูลทั่วไป
          const write = args as { create: unknown; update: unknown };
          write.create = encryptData(model, write.create, encryption);
          write.update = encryptData(model, write.update, encryption);
        }
        const readArgs = operation === "count" ? args : selectEncryptedNumbers(model, args as Record<string, unknown>);
        const result = await query(readArgs as never);
        decryptResult(model, result, encryption);
        return result;
      },
    },
  },
});
