import { Prisma, PrismaClient } from "@prisma/client";
import { normalizeDatabaseUrl } from "./database-url";
import { requireEnv } from "./env";
import { getFieldEncryption, isEncryptedField } from "./field-encryption";
import { encryptedFields, encryptedJson, encryptedNumbers, encryptJson, encryptNumber } from "./prisma-field-encryption";

const BATCH_SIZE = 500;
type Key = string | number | null;
type Row = Record<string, unknown>;
type Encryption = ReturnType<typeof getFieldEncryption>;
/** คอลัมน์หนึ่งที่ต้องเข้ารหัส encrypt คืน undefined เมื่อแถวนั้นไม่มีอะไรต้องทำ */
type Target = {
  columns: string[];
  encrypt: (row: Row) => { plaintext: Prisma.Sql; ciphertext: Prisma.Sql } | undefined;
  set: Prisma.Sql;
  unchanged: Prisma.Sql;
};

// ชื่อตารางและคอลัมน์มาจากรายการฟิลด์และ schema เท่านั้น ค่าจากแถวส่งเป็น parameters
const identifier = (name: string) => Prisma.raw(`"${name.replaceAll('"', '""')}"`);
const column = (alias: string, name: string) => Prisma.sql`${identifier(alias)}.${identifier(name)}`;

const isPlainJson = (value: unknown) => value != null && !(typeof value === "string" && isEncryptedField(value));

/** รวมทุกคอลัมน์ของตารางที่ต้องเข้ารหัส ทั้งข้อความ คะแนน และ JSON */
function encryptionTargets(modelName: string, encryption: Encryption): Target[] {
  const texts = (encryptedFields as Partial<Record<string, readonly string[]>>)[modelName] ?? [];
  const numbers = (encryptedNumbers as Partial<Record<string, Record<string, { column: string; blank: 0 | null }>>>)[modelName] ?? {};
  const json = (encryptedJson as Partial<Record<string, Record<string, true | readonly string[]>>>)[modelName] ?? {};
  const cipher = Prisma.raw("v.ciphertext");
  const same = (field: string) => Prisma.sql`${column("t", field)} = v.plaintext`;
  return [
    ...texts.map((field): Target => ({
      columns: [field], set: Prisma.sql`${identifier(field)} = ${cipher}`, unchanged: same(field),
      encrypt: ({ [field]: value }) => typeof value === "string" && !isEncryptedField(value)
        ? { plaintext: Prisma.sql`${value}::text`, ciphertext: Prisma.sql`${encryption.encrypt(value)}::text` } : undefined,
    })),
    ...Object.entries(numbers).map(([field, { column: pair, blank }]): Target => ({
      columns: [field, pair],
      set: Prisma.sql`${identifier(field)} = ${blank === null ? Prisma.raw("NULL") : Prisma.raw(String(blank))}, ${identifier(pair)} = ${cipher}`,
      unchanged: Prisma.sql`${same(field)} AND ${column("t", pair)} IS NULL`,
      encrypt: ({ [field]: value, [pair]: stored }) => typeof value === "number" && stored === null
        ? { plaintext: Prisma.sql`${value}::int`, ciphertext: Prisma.sql`${encryptNumber(value, encryption)}::text` } : undefined,
    })),
    ...Object.entries(json).map(([field, keys]): Target => ({
      columns: [field], set: Prisma.sql`${identifier(field)} = ${cipher}`, unchanged: same(field),
      encrypt: ({ [field]: value }) => {
        if (!isPlainJson(value) || (keys !== true && typeof value !== "object")) return undefined;
        const plainKeys = keys === true ? keys : keys.filter((key) => isPlainJson((value as Row)[key]));
        if (plainKeys !== true && !plainKeys.length) return undefined;
        return {
          plaintext: Prisma.sql`${JSON.stringify(value)}::jsonb`,
          ciphertext: Prisma.sql`${JSON.stringify(encryptJson(value, plainKeys, encryption))}::jsonb`,
        };
      },
    })),
  ];
}

/** แบ่งหน้าตาม primary key และเขียนเฉพาะค่าที่ยังตรงกับตอนอ่าน */
export async function backfillEncryptedFields(db: PrismaClient, dryRun: boolean) {
  const encryption = getFieldEncryption(true);
  const modelNames = new Set([encryptedFields, encryptedNumbers, encryptedJson].flatMap((fields) => Object.keys(fields)));
  for (const modelName of modelNames) {
    const targets = encryptionTargets(modelName, encryption);
    const model = Prisma.dmmf.datamodel.models.find(({ name }) => name === modelName);
    const ids = model?.primaryKey?.fields ?? model?.fields.filter(({ isId }) => isId).map(({ name }) => name);
    if (!ids?.length) throw new Error("Backfill model must have a primary key");

    const table = identifier(modelName);
    const keys = Prisma.join(ids.map(identifier));
    const projection = Prisma.join([...new Set([...ids, ...targets.flatMap(({ columns }) => columns)])].map(identifier));
    const joinKeys = Prisma.join(ids.map((id) => Prisma.sql`${column("t", id)} = ${column("v", id)}`), " AND ");
    let cursor: Key[] | undefined;
    let candidates = 0;
    let updated = 0;

    while (true) {
      const after = cursor
        ? Prisma.sql`WHERE ROW(${keys}) > ROW(${Prisma.join(cursor)})`
        : Prisma.empty;
      const rows: Row[] = await db.$queryRaw`
        SELECT ${projection} FROM ${table} ${after} ORDER BY ${keys} LIMIT ${BATCH_SIZE}
      `;
      if (rows.length === 0) break;
      const last = rows[rows.length - 1];
      cursor = ids.map((id) => last[id] as Key);

      for (const { encrypt, set, unchanged } of targets) {
        const changes: Prisma.Sql[] = [];
        for (const row of rows) {
          const change = encrypt(row);
          if (!change) continue;
          candidates += 1;
          if (!dryRun) {
            changes.push(Prisma.sql`(${Prisma.join(ids.map((id) => row[id] as Key))}, ${change.plaintext}, ${change.ciphertext})`);
          }
        }
        if (changes.length === 0) continue;
        updated += await db.$executeRaw`
          UPDATE ${table} AS t
          SET ${set}
          FROM (VALUES ${Prisma.join(changes)}) AS v (${keys}, plaintext, ciphertext)
          WHERE ${joinKeys} AND ${unchanged}
        `;
      }
      if (rows.length < BATCH_SIZE) break;
    }

    console.info(`${modelName}: candidates=${candidates} updated=${updated}${dryRun ? " (dry run)" : ""}`);
    if (!dryRun && candidates !== updated) {
      console.warn(`${modelName}: ${candidates - updated} values changed during backfill; rerun to rescan`);
    }
  }
}

/** รันจากสคริปต์ในเครื่องหรือไฟล์ที่คอมไพล์แล้วใน Docker */
export async function runFieldEncryptionBackfill(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--dry-run")) {
    console.error("Usage: fields:encrypt [--dry-run]");
    process.exitCode = 1;
    return;
  }

  let db: PrismaClient | undefined;
  try {
    getFieldEncryption(true);
    const url = normalizeDatabaseUrl(requireEnv("DATABASE_URL"));
    db = new PrismaClient({ datasources: { db: { url } } });
    await backfillEncryptedFields(db, args[0] === "--dry-run");
  } catch (error) {
    const failure = error as { name?: string; code?: string };
    console.error(`Field encryption backfill failed (${failure.code ?? failure.name ?? "unknown error"}); verify key configuration and database access`);
    process.exitCode = 1;
  } finally {
    await db?.$disconnect();
  }
}

if (require.main === module) void runFieldEncryptionBackfill();
