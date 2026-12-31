import assert from "node:assert/strict";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { deleteSiteMediaImage, parseImageDataUrl, saveSiteMediaImage, resolveSiteMediaFile, SITE_MEDIA_MAX_BYTES } from "./site-media";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const dataUrl = (mime: string, buffer: Buffer) => `data:${mime};base64,${buffer.toString("base64")}`;

test("parseImageDataUrl: คืนชนิดและเนื้อไฟล์ และปฏิเสธชนิด ขนาด หรือเนื้อไฟล์ที่ไม่ตรง", () => {
  assert.deepEqual(parseImageDataUrl(dataUrl("image/png", png)), { mime: "image/png", extension: "png", buffer: png });
  for (const bad of [
    dataUrl("image/svg+xml", png),
    dataUrl("image/jpeg", png),
    dataUrl("image/png", Buffer.concat([png, Buffer.alloc(SITE_MEDIA_MAX_BYTES)])),
    "data:image/png;base64,====",
  ]) {
    assert.ok("error" in parseImageDataUrl(bad), bad.slice(0, 40));
  }
});

test("deleteSiteMediaImage: ลบเฉพาะไฟล์ในโฟลเดอร์สื่อ ชื่อที่พาออกนอกโฟลเดอร์ไม่ถูกลบ", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "nucare-media-"));
  const previous = process.env.UPLOADS_DIR;
  process.env.UPLOADS_DIR = root;
  t.after(async () => {
    if (previous === undefined) delete process.env.UPLOADS_DIR;
    else process.env.UPLOADS_DIR = previous;
    await rm(root, { recursive: true, force: true });
  });
  const outside = path.join(root, "outside.png");
  await writeFile(outside, png);
  const name = await saveSiteMediaImage(png, "png", "ANNOUNCEMENT");

  await deleteSiteMediaImage("../outside.png");
  await deleteSiteMediaImage("__link__");
  await access(outside);

  await deleteSiteMediaImage(name);
  await assert.rejects(access(resolveSiteMediaFile(name)!), { code: "ENOENT" });
  await deleteSiteMediaImage(name);
});
