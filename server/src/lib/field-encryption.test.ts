import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, unlinkSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Prisma, PrismaClient } from "@prisma/client";
import { applyFileBackedEnvironmentVariables } from "./env";
import { createFieldEncryption } from "./field-encryption";
import { backfillEncryptedFields } from "./field-encryption-backfill";
import { fieldEncryptionExtension } from "./prisma-field-encryption";

const key = () => randomBytes(32).toString("base64");

test("round trips UTF-8 and empty strings with randomized IVs", () => {
  const encryption = createFieldEncryption(`k1:${key()}`);
  const text = "บันทึกการดูแล 🌱";
  const first = encryption.encrypt(text);
  const second = encryption.encrypt(text);
  assert.match(first, /^enc:v1:k1:/);
  assert.notEqual(first, second);
  assert.equal(Buffer.from(first.split(":")[3], "base64").length, 12);
  assert.equal(Buffer.from(first.split(":")[4], "base64").length, 16);
  assert.equal(encryption.decrypt(first), text);
  assert.equal(encryption.decrypt(second), text);
  assert.equal(encryption.decrypt(encryption.encrypt("")), "");
  assert.equal(encryption.decrypt(encryption.encrypt("enc:v1:entered-by-user")), "enc:v1:entered-by-user");
});

test("rejects tampered ciphertext, authentication tags and malformed envelopes", () => {
  const encryption = createFieldEncryption(`k1:${key()}`);
  const stored = encryption.encrypt("fixture");
  for (const index of [3, 4, 5]) {
    const parts = stored.split(":");
    const bytes = Buffer.from(parts[index], "base64");
    bytes[0] ^= 1;
    parts[index] = bytes.toString("base64");
    assert.throws(() => encryption.decrypt(parts.join(":")), /Invalid or tampered/);
  }
  assert.throws(() => encryption.decrypt(`${stored}:`), /Invalid or tampered/);
  assert.throws(() => encryption.decrypt("enc:v1:k1:bad"), /Invalid or tampered/);
});

test("passes through legacy plaintext and nullish fields", () => {
  const encryption = createFieldEncryption(`k1:${key()}`);
  assert.equal(encryption.decrypt("บันทึกเดิม"), "บันทึกเดิม");
  assert.equal(encryption.encrypt(null), null);
  assert.equal(encryption.decrypt(undefined), undefined);
});

test("reads old keys and writes with the first configured key", () => {
  const oldKey = key();
  const newKey = key();
  const stored = createFieldEncryption(`old:${oldKey}`).encrypt("previous");
  const rotated = createFieldEncryption(`new:${newKey}, old:${oldKey}`);
  assert.equal(rotated.decrypt(stored), "previous");
  assert.match(rotated.encrypt("current"), /^enc:v1:new:/);
  assert.throws(() => createFieldEncryption(`new:${newKey}`).decrypt(stored), /No field encryption key/);
});

test("reads a keyring from the existing FILE convention", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nucare-field-key-"));
  const file = join(dir, "keys.txt");
  t.after(() => {
    unlinkSync(file);
    rmdirSync(dir);
  });
  writeFileSync(file, `k1:${key()}\n`);
  const env: NodeJS.ProcessEnv = { FIELD_ENCRYPTION_KEYS_FILE: file };
  applyFileBackedEnvironmentVariables(env);
  assert.match(createFieldEncryption(env.FIELD_ENCRYPTION_KEYS, true).encrypt("fixture"), /^enc:v1:k1:/);
});

test("requires keys when configured to fail closed and warns once for local passthrough", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  assert.equal(createFieldEncryption(undefined).encrypt("local"), "local");
  assert.equal(createFieldEncryption(" ").decrypt("fixture"), "fixture");
  assert.equal(warn.mock.callCount(), 1);
  assert.throws(() => createFieldEncryption(undefined, true), /is required/);
  assert.throws(() => createFieldEncryption(undefined).decrypt("enc:v1:k1:a:b:c"), /No field encryption key/);
  const first = key();
  for (const invalid of [`k1:${first}!`, `k1:${first},k1:${key()}`, "k1:YWJj", `bad key:${first}`]) {
    assert.throws(() => createFieldEncryption(invalid), /32-byte keys/);
  }
});

test("Prisma hooks encrypt nested writes and decrypt nested select and include results", async (t) => {
  const previous = process.env.FIELD_ENCRYPTION_KEYS;
  const keyring = `k1:${key()}`;
  process.env.FIELD_ENCRYPTION_KEYS = keyring;
  t.after(() => {
    if (previous === undefined) delete process.env.FIELD_ENCRYPTION_KEYS;
    else process.env.FIELD_ENCRYPTION_KEYS = previous;
  });

  const encryption = createFieldEncryption(keyring);
  const client = new PrismaClient().$extends(fieldEncryptionExtension).$extends({
    query: {
      user: {
        async update({ args }) {
          const write = args.data.studentEmergencyCases?.update;
          assert.ok(write && !Array.isArray(write));
          assert.deepEqual(write.where, { id: "emergency" });
          const summary = write.data.summary;
          assert.ok(summary && typeof summary === "object");
          assert.ok(typeof summary.set === "string");
          assert.match(summary.set, /^enc:v1:k1:/);
          assert.equal(encryption.decrypt(summary.set), "updated emergency");
          return { studentEmergencyCases: [{ summary: summary.set }] };
        },
        async findUnique({ args }) {
          assert.ok(args.select?.studentEmergencyCases);
          return {
            studentEmergencyCases: [
              { summary: encryption.encrypt("stored emergency") },
              { summary: "legacy emergency" },
            ],
            studentReferrals: [{ staffNote: encryption.encrypt("staff note"), reason: "searchable reason" }],
          };
        },
      },
      openConsultationMessage: {
        async upsert({ args }) {
          assert.deepEqual(args.where, { roomId_sequence: { roomId: "room", sequence: 1 } });
          assert.match(args.create.body, /^enc:v1:k1:/);
          assert.equal(encryption.decrypt(args.create.body), "created message");
          assert.equal(typeof args.update.body, "string");
          assert.match(args.update.body as string, /^enc:v1:k1:/);
          return { body: args.update.body };
        },
      },
    },
  });
  t.after(() => client.$disconnect());

  const args = {
    where: { id: "student" },
    data: { studentEmergencyCases: { update: { where: { id: "emergency" }, data: { summary: { set: "updated emergency" } } } } },
    include: { studentEmergencyCases: true },
  } as const;
  const updated = await client.user.update(args);
  assert.equal(updated.studentEmergencyCases[0].summary, "updated emergency");
  assert.equal(args.data.studentEmergencyCases.update.data.summary.set, "updated emergency");
  const read = await client.user.findUnique({
    where: { id: "student" },
    select: { studentEmergencyCases: { select: { summary: true } }, studentReferrals: { select: { staffNote: true, reason: true } } },
  });
  assert.deepEqual(read, {
    studentEmergencyCases: [{ summary: "stored emergency" }, { summary: "legacy emergency" }],
    studentReferrals: [{ staffNote: "staff note", reason: "searchable reason" }],
  });
  const message = await client.openConsultationMessage.upsert({
    where: { roomId_sequence: { roomId: "room", sequence: 1 } },
    create: { roomId: "room", sequence: 1, author: "STUDENT", clientMessageId: "test", body: "created message" },
    update: { body: "updated message" },
    select: { body: true },
  });
  assert.equal(message.body, "updated message");
});

test("backfill dry-run skips writes and updates only plaintext that still matches", async (t) => {
  const previous = process.env;
  const keyring = `k1:${key()}`;
  process.env = { ...previous, FIELD_ENCRYPTION_KEYS: keyring };
  t.after(() => { process.env = previous; });
  const encryption = createFieldEncryption(keyring);
  const info = t.mock.method(console, "info", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  const db = {
    async $queryRaw(strings: TemplateStringsArray, ...values: unknown[]) {
      const statement = Prisma.sql(strings, ...values);
      assert.equal(statement.values.at(-1), 500);
      return statement.sql.includes('FROM "CareRecord"') ? [
        { id: "legacy", action: "legacy action", outcome: null },
        { id: "encrypted", action: encryption.encrypt("already encrypted"), outcome: null },
      ] : [];
    },
    async $executeRaw(strings: TemplateStringsArray, ...values: unknown[]) {
      const statement = Prisma.sql(strings, ...values);
      assert.match(statement.sql, /WHERE "t"\."id" = "v"\."id" AND "t"\."action" = v\.plaintext/);
      const [id, old, ciphertext] = statement.values;
      assert.equal(id, "legacy");
      assert.equal(old, "legacy action");
      assert.equal(typeof ciphertext === "string" && encryption.decrypt(ciphertext), old);
      return 0; // จำลองข้อมูลถูกแก้หลังคำสั่ง SELECT
    },
  };
  const execute = t.mock.method(db, "$executeRaw");
  await backfillEncryptedFields(db as unknown as PrismaClient, true);
  assert.equal(execute.mock.callCount(), 0);
  assert.deepEqual(info.mock.calls[0].arguments, ["CareRecord: candidates=1 updated=0 (dry run)"]);
  await backfillEncryptedFields(db as unknown as PrismaClient, false);
  assert.equal(execute.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0].arguments[0]), /1 values changed during backfill/);
});
