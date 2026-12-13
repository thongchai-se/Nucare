import { Prisma, PrismaClient } from "@prisma/client";
import { normalizeDatabaseUrl } from "./database-url";
import { requireEnv } from "./env";
import { getFieldEncryption, isEncryptedField } from "./field-encryption";
import { encryptedFields } from "./prisma-field-encryption";

const BATCH_SIZE = 500;
type Row = Record<string, string | number | null>;

// ชื่อตารางและคอลัมน์มาจากรายการฟิลด์และ schema เท่านั้น ค่าจากแถวส่งเป็น parameters
const identifier = (name: string) => Prisma.raw(`"${name.replaceAll('"', '""')}"`);
const column = (alias: string, name: string) => Prisma.sql`${identifier(alias)}.${identifier(name)}`;

/** แบ่งหน้าตาม primary key และเขียนเฉพาะค่าที่ยังตรงกับตอนอ่าน */
export async function backfillEncryptedFields(db: PrismaClient, dryRun: boolean) {
  const encryption = getFieldEncryption(true);
  for (const [modelName, fields] of Object.entries(encryptedFields)) {
    const model = Prisma.dmmf.datamodel.models.find(({ name }) => name === modelName);
    const ids = model?.primaryKey?.fields ?? model?.fields.filter(({ isId }) => isId).map(({ name }) => name);
    if (!ids?.length) throw new Error("Backfill model must have a primary key");

    const table = identifier(modelName);
    const keys = Prisma.join(ids.map(identifier));
    const projection = Prisma.join([...ids, ...fields].map(identifier));
    const joinKeys = Prisma.join(ids.map((id) => Prisma.sql`${column("t", id)} = ${column("v", id)}`), " AND ");
    let cursor: Array<Row[string]> | undefined;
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
      cursor = ids.map((id) => last[id]);

      for (const field of fields) {
        const changes: Prisma.Sql[] = [];
        for (const row of rows) {
          const value = row[field];
          if (typeof value !== "string" || isEncryptedField(value)) continue;
          candidates += 1;
          if (!dryRun) {
            changes.push(Prisma.sql`(${Prisma.join(ids.map((id) => row[id]))}, ${value}::text, ${encryption.encrypt(value)}::text)`);
          }
        }
        if (changes.length === 0) continue;
        updated += await db.$executeRaw`
          UPDATE ${table} AS t
          SET ${identifier(field)} = v.ciphertext
          FROM (VALUES ${Prisma.join(changes)}) AS v (${keys}, plaintext, ciphertext)
          WHERE ${joinKeys} AND ${column("t", field)} = v.plaintext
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
