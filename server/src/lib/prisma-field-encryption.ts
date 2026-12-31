import { Prisma } from "@prisma/client";
import { getFieldEncryption } from "./field-encryption";

/** ฟิลด์ข้อความอิสระที่เข้ารหัสได้โดยไม่กระทบตัวกรองฝั่งฐานข้อมูล */
export const encryptedFields = {
  CareRecord: ["action", "outcome"],
  SpecializedCareRecord: ["summary", "interventionPlan", "confidentialNotes"],
  CaseReferral: ["studentRequestNote", "staffNote", "closedReason", "advisorMessage", "carePlanGoal"],
  CaseFollowUp: ["note"],
  CarePlanStep: ["title", "result"],
  EmergencyCase: ["summary"],
  BehaviorRecord: ["details"],
  LearningIssue: ["details", "resolutionNote"],
  LearningPlanStep: ["title", "result"],
  DataCorrectionRequest: ["reason", "reviewReason"],
  ConsultationRequest: ["note", "advisorNote"],
  EphemeralChatMessage: ["body"],
  OpenConsultationMessage: ["body"],
  StudentChatMemory: ["summary", "lastTopic"],
  Alert: ["message", "resolutionNote"],
} as const satisfies Partial<Record<Prisma.ModelName, readonly string[]>>;

const fieldsByModel: Partial<Record<string, readonly string[]>> = encryptedFields;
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
          args.create = encryptData(model, args.create, encryption) as typeof args.create;
          args.update = encryptData(model, args.update, encryption) as typeof args.update;
        }
        const result = await query(args);
        decryptResult(model, result, encryption);
        return result;
      },
    },
  },
});
