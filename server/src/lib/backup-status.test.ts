import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { BACKUP_OVERDUE_MS, evaluateBackup, readBackupStatus, remindFailedBackup } from "./backup-status";

const now = new Date("2026-12-20T05:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

test("แยกสถานะสำรองสำเร็จ รอรอบแรก ล้มเหลว และเลยกำหนด", () => {
  const state = (started: Date | null, success: Date | null, failure: Date | null) =>
    evaluateBackup({ started, success, failure }, now).state;
  assert.equal(state(ago(1), null, null), "waiting");
  assert.equal(state(ago(BACKUP_OVERDUE_MS + 1), null, null), "overdue");
  assert.equal(state(null, null, null), "overdue");
  assert.equal(state(null, ago(BACKUP_OVERDUE_MS), null), "ok");
  assert.equal(state(null, ago(BACKUP_OVERDUE_MS + 1), null), "overdue");
  assert.equal(state(null, ago(2000), ago(1000)), "failed");
  assert.equal(state(null, ago(1000), ago(2000)), "ok");
  assert.equal(state(ago(1), null, ago(1)), "failed");
});

test("อ่านเวลาจากไฟล์ และข้ามเมื่อไม่มี service backup", async () => {
  assert.equal(await readBackupStatus(now, ""), null);
  const directory = await mkdtemp(path.join(tmpdir(), "nucare-backup-"));
  try {
    assert.equal((await readBackupStatus(now, directory))?.state, "overdue");
    await writeFile(path.join(directory, "last-success"), `${ago(60_000).getTime() / 1000}\n`);
    assert.deepEqual(await readBackupStatus(now, directory), { ok: true, state: "ok", lastSuccessAt: ago(60_000).toISOString() });
    await writeFile(path.join(directory, "last-failure"), "broken");
    assert.equal((await readBackupStatus(now, directory))?.ok, true);
  } finally {
    await rm(directory, { recursive: true });
  }
});

test("เตือนผู้ดูแลวันละครั้ง และเริ่มนับใหม่เมื่อสำรองกลับมาปกติ", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "nucare-backup-"));
  const before = { status: process.env.BACKUP_STATUS_DIR, webhook: process.env.ALERT_WEBHOOK_URL };
  process.env.BACKUP_STATUS_DIR = directory;
  delete process.env.ALERT_WEBHOOK_URL;
  t.after(async () => {
    if (before.status === undefined) delete process.env.BACKUP_STATUS_DIR; else process.env.BACKUP_STATUS_DIR = before.status;
    if (before.webhook !== undefined) process.env.ALERT_WEBHOOK_URL = before.webhook;
    await rm(directory, { recursive: true });
  });
  const sent: string[] = [];
  const remind = (at: Date) => remindFailedBackup(
    at, async () => [{ email: "admin@example.invalid" }, { email: null }],
    async ({ to }) => { sent.push(String(to)); return { ok: true, provider: "test" }; },
  );
  const mark = (name: string, at: Date) => writeFile(path.join(directory, name), String(at.getTime() / 1000));
  const hour = 60 * 60 * 1000;
  const later = (hours: number) => new Date(now.getTime() + hours * hour);

  await mark("last-failure", ago(1000));
  await remind(now);
  await remind(later(1));
  assert.deepEqual(sent, ["admin@example.invalid"]);
  await remind(later(24));
  assert.equal(sent.length, 2);
  await mark("last-success", later(25));
  await remind(later(25));
  assert.equal(sent.length, 2);
  await mark("last-failure", later(26));
  await remind(later(26));
  assert.equal(sent.length, 3);
});
