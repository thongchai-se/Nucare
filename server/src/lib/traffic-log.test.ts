import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createTrafficLogQueue,
  sanitizeTrafficPath,
  sanitizeUserAgent,
  shouldSkipTrafficLogPath,
  writeTrafficLog,
  writeTrafficLogs,
} from "./traffic-log";

describe("traffic-log sanitizers", () => {
  it("ตัด query string ออกจาก path", () => {
    assert.equal(
      sanitizeTrafficPath("/api/auth/login?token=secret&x=1"),
      "/api/auth/login"
    );
  });

  it("จำกัดความยาว user-agent", () => {
    const longAgent = `Mozilla/${"x".repeat(400)}`;
    const sanitized = sanitizeUserAgent(longAgent);
    assert.ok(sanitized);
    assert.ok(sanitized!.length <= 300);
    assert.ok(sanitized!.endsWith("…"));
  });

  it("คืน null เมื่อไม่มี user-agent", () => {
    assert.equal(sanitizeUserAgent(undefined), null);
    assert.equal(sanitizeUserAgent("   "), null);
  });
});

describe("shouldSkipTrafficLogPath", () => {
  it("TL-01 ข้ามหน้าแรก health และ session", () => {
    assert.equal(shouldSkipTrafficLogPath("/api/health"), true);
    assert.equal(shouldSkipTrafficLogPath("/api/health/ready"), true);
    assert.equal(shouldSkipTrafficLogPath("/"), true);
    assert.equal(shouldSkipTrafficLogPath("/api/auth/session"), true);
  });

  it("TL-02 ไม่ข้าม API ทั่วไป", () => {
    assert.equal(shouldSkipTrafficLogPath("/api/auth/login"), false);
    assert.equal(shouldSkipTrafficLogPath("/api/mental-health/dashboard"), false);
    assert.equal(shouldSkipTrafficLogPath("/api/chat/unread-count"), false);
  });
});

type Db = NonNullable<Parameters<typeof writeTrafficLogs>[1]>;
const entry = (actorUserId?: string) => ({ method: "GET", path: "/api/test", statusCode: 200, actorUserId });

/** ฐานข้อมูลจำลองที่จำลำดับการล็อกและแถวที่เขียน */
const fakeDb = (accounts: Set<string>, failWhen: (actorIds: string[]) => boolean = () => false) => {
  const events: string[] = [];
  const createMany = async ({ data }: { data: Array<{ actorUserId: string | null }> }) => {
    events.push(`write:${data.map(({ actorUserId }) => actorUserId ?? "-").join(",")}`);
  };
  const db = {
    trafficLog: { createMany },
    $transaction: async (work: (tx: unknown) => Promise<void>) => work({
      $queryRaw: async (query: TemplateStringsArray, { values }: { values: string[] }) => {
        assert.match(query.join(""), /ORDER BY "id" FOR KEY SHARE/);
        events.push(`lock:${values.join(",")}`);
        if (failWhen(values)) throw new Error("deadlock");
        return values.filter((id) => accounts.has(id)).map((id) => ({ id }));
      },
      trafficLog: { createMany },
    }),
  } as unknown as Db;
  return { db, events };
};

it("serializes attributed traffic with deletion and skips a late log after the account is gone", async () => {
  const accounts = new Set(["student"]);
  const { db, events } = fakeDb(accounts);
  await writeTrafficLog(entry("student"), db);
  accounts.clear();
  await writeTrafficLog(entry("student"), db);
  assert.deepEqual(events, ["lock:student", "write:student", "lock:student"]);
});

it("TL-03 เขียนเป็นชุดเดียว ล็อกแต่ละบัญชีครั้งเดียวตามลำดับ และข้ามเฉพาะบัญชีที่ถูกลบ", async () => {
  const { db, events } = fakeDb(new Set(["a", "b"]));
  await writeTrafficLogs([entry("b"), entry(), entry("a"), entry("gone"), entry("b")], db);
  assert.deepEqual(events, ["lock:a,b,gone", "write:b,-,a,b"]);
});

it("TL-04 ชุดที่เขียนไม่สำเร็จเขียนใหม่ทีละแถว แถวอื่นไม่หาย", async () => {
  const { db, events } = fakeDb(new Set(["a", "b"]), (ids) => ids.length > 1);
  await writeTrafficLogs([entry("a"), entry("b"), entry()], db);
  assert.deepEqual(events.filter((event) => event.startsWith("write")), ["write:a", "write:b", "write:-"]);
});

it("TL-05 คิวรวมหลายคำขอ เก็บเวลาจริงของแต่ละคำขอ และเขียนครบเมื่อปิดเซิร์ฟเวอร์", async () => {
  const batches: Array<Parameters<typeof writeTrafficLogs>[0]> = [];
  const queue = createTrafficLogQueue(async (inputs) => { batches.push(inputs); });
  for (let index = 0; index < 205; index += 1) queue.add(entry("a"));
  assert.deepEqual(batches.map(({ length }) => length), [200]);
  await queue.flush();
  assert.deepEqual(batches.map(({ length }) => length), [200, 5]);
  assert.ok(batches.flat().every(({ createdAt }) => createdAt instanceof Date));
  await queue.flush();
  assert.equal(batches.length, 2);
});

it("TL-06 ระหว่างที่ชุดก่อนยังเขียนไม่เสร็จ รายการใหม่รอรวมเป็นชุดเดียว ไม่เปิดธุรกรรมซ้อน", async () => {
  const sizes: number[] = [];
  let active = 0;
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const queue = createTrafficLogQueue(async (inputs) => {
    active += 1;
    assert.equal(active, 1);
    sizes.push(inputs.length);
    await gate;
    active -= 1;
  });
  for (let index = 0; index < 650; index += 1) queue.add(entry("a"));
  assert.deepEqual(sizes, [200]);
  release();
  await queue.flush();
  assert.deepEqual(sizes, [200, 450]);
});
