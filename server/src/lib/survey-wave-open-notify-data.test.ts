import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { getEmailProvider, resetEmailProviderCache } from "./email";
import { notifyOpenWaveStudents } from "./survey-wave-open-notify";

function setEnv(t: TestContext, values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
}

test("notifyOpenWaveStudents: แจ้งคนที่ยังไม่เคยได้รับ อีเมลแบบติดตามไม่ระบุชื่อแบบประเมิน", async (t) => {
  setEnv(t, { EMAIL_PROVIDER: "smtp", EMAIL_NOTIFY_ON_WAVE_OPEN: "true", CLIENT_ORIGIN: "http://localhost:3000" });
  resetEmailProviderCache();
  t.after(resetEmailProviderCache);
  const sent: any[] = [];
  t.mock.method(getEmailProvider(), "send", async (message: any) => { sent.push(message); return { ok: true as const }; });
  const alerts: any[] = [];
  const student = (id: string) => ({ completedAt: null, student: { id, email: `${id}@example.invalid`, name: "นักศึกษา ตัวอย่าง" } });
  useFakePrisma(t, {
    surveyWave: {
      findFirst: async () => ({
        label: "รอบตัวอย่าง", kind: "FOLLOW_UP", survey: { title: "แบบลับ" }, assignments: [student("a"), student("b")],
      }),
    },
    alert: {
      findMany: async () => [{ recipientUserId: "a" }],
      createMany: async ({ data }: any) => { alerts.push(...data); return { count: data.length }; },
    },
  });

  assert.deepEqual(await notifyOpenWaveStudents({ waveId: "w1", actorUserId: "staff" }), { notifiedCount: 1, emailedCount: 1 });
  assert.deepEqual(alerts.map((row) => [row.recipientUserId, row.sourceId, row.actorUserId]), [["b", "w1", "staff"]]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "b@example.invalid");
  assert.equal(`${sent[0].subject}${sent[0].text}`.includes("แบบลับ"), false);
});

test("notifyOpenWaveStudents: รอบที่ไม่เปิดรับหรือฐานข้อมูลล้มคืนศูนย์โดยไม่ throw", async (t) => {
  let fail = false;
  useFakePrisma(t, {
    surveyWave: { findFirst: async () => { if (fail) throw new Error("down"); return null; } },
  });
  const none = { notifiedCount: 0, emailedCount: 0 };
  assert.deepEqual(await notifyOpenWaveStudents({ waveId: "w1" }), none);
  fail = true;
  assert.deepEqual(await notifyOpenWaveStudents({ waveId: "w1" }), none);
});
