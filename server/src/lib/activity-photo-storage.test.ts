import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fakeDb } from "../test-support/fake-prisma";
import { deleteActivityPhotoFile, readActivityPhoto, storeActivityPhoto } from "./activity-photo-storage";

const image = { mime: "image/png", extension: "png", buffer: Buffer.from("synthetic-image") };

async function tempUploads(t: TestContext): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "nucare-photo-"));
  const previous = process.env.UPLOADS_DIR;
  process.env.UPLOADS_DIR = root;
  t.after(async () => {
    if (previous === undefined) delete process.env.UPLOADS_DIR;
    else process.env.UPLOADS_DIR = previous;
    await rm(root, { recursive: true, force: true });
  });
  return root;
}

test("บันทึก อ่าน และลบไฟล์รูปกิจกรรม", async (t) => {
  await tempUploads(t);
  let stored: any = null;
  const tx = fakeDb<any>({
    activityPhoto: {
      findUnique: async () => stored,
      upsert: async ({ create }: any) => (stored = { id: 7, ...create }),
    },
  });
  assert.deepEqual(await storeActivityPhoto(tx, "activity-1", image), { id: 7, created: true });
  assert.deepEqual(await readActivityPhoto(stored), image.buffer);

  await deleteActivityPhotoFile(stored);
  assert.equal(await readActivityPhoto(stored), null);
  // รูปเดิมที่ไฟล์หายจะถูกเขียนคืนโดยไม่นับเป็นรูปใหม่
  assert.deepEqual(await storeActivityPhoto(tx, "activity-1", image), { id: 7, created: false });
  assert.deepEqual(await readActivityPhoto(stored), image.buffer);
});

test("รูปที่ยังเก็บในฐานอ่านจากฐาน และข้อมูลชื่อไฟล์ผิดรูปถูกปฏิเสธโดยไม่แตะดิสก์", async (t) => {
  const root = await tempUploads(t);
  const photo = { id: 1, activityId: "a", digest: "a".repeat(64), mime: "image/png", content: new Uint8Array() };
  assert.deepEqual(await readActivityPhoto({ ...photo, content: new Uint8Array([1, 2]) }), Buffer.from([1, 2]));
  for (const bad of [{ digest: "../../etc" }, { mime: "text/html" }, { id: 0 }]) {
    await assert.rejects(readActivityPhoto({ ...photo, ...bad }), /Invalid stored activity photo/);
    await assert.rejects(deleteActivityPhotoFile({ ...photo, ...bad }), /Invalid stored activity photo/);
  }
  assert.deepEqual(await readdir(root), []);
});
