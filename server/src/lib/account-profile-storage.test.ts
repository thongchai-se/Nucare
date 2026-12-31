import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { readAccountAvatarFile, readAccountProfileMetadata, retireAccountProfile, stageAccountProfile } from "./account-profile-storage";

const id = "user-fixture";
const empty = { phone: null, file: null, legacyImage: null };
const image = { mime: "image/png", extension: "png", buffer: Buffer.from("synthetic-avatar") };

async function tempUploads(t: TestContext): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), "nucare-profile-"));
  const previous = process.env.UPLOADS_DIR;
  process.env.UPLOADS_DIR = root;
  t.after(async () => {
    if (previous === undefined) delete process.env.UPLOADS_DIR;
    else process.env.UPLOADS_DIR = previous;
    await rm(root, { recursive: true, force: true });
  });
}

test("retireAccountProfile ลบ metadata และรูปรุ่นเก่า แต่เก็บรูปที่ยังใช้อยู่", async (t) => {
  await tempUploads(t);
  const kept = await stageAccountProfile(id, empty, { image });
  const file = kept.metadata.file!;
  await retireAccountProfile(id, kept.reference, file, file);
  assert.deepEqual(await readAccountAvatarFile(id, file), image.buffer);
  assert.equal((await readAccountProfileMetadata(id, kept.reference)).file, null);

  await retireAccountProfile(id, kept.reference, file, null);
  assert.equal(await readAccountAvatarFile(id, file), null);
});

test("retireAccountProfile ไม่ลบอะไรเมื่อตัวชี้ไม่ใช่ของบัญชีนี้", async (t) => {
  await tempUploads(t);
  const staged = await stageAccountProfile(id, empty, { image });
  const file = staged.metadata.file!;
  await retireAccountProfile("other-user", staged.reference, file, null);
  await retireAccountProfile(id, "https://example.invalid/a.png", file, null);
  await retireAccountProfile(id, null, file, null);
  assert.deepEqual(await readAccountAvatarFile(id, file), image.buffer);
  assert.equal((await readAccountProfileMetadata(id, staged.reference)).file, file);
  assert.equal(await readAccountAvatarFile("other-user", file), null);
});
