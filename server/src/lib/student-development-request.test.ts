import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import { fakeDb } from "../test-support/fake-prisma";
import { HEALTH_DATA_CONSENT_VERSION } from "./health-data-consent";
import { cancelDevelopmentRequest, createDevelopmentRequest, developmentRequestSchema, notifyCareTeamOfRequest } from "./student-development-request";

type Tx = Prisma.TransactionClient;
const user = (id: string) => ({ id, email: `${id}@example.invalid` });
const secret = "ข้อความส่วนตัวของนักศึกษา";

function fixture(options: { consent?: boolean; open?: boolean; carer?: boolean } = {}) {
  const alerts: any[] = [];
  const cases: any[] = [];
  const tx = fakeDb<Tx>({
    $queryRaw: async () => [{ id: "student" }],
    healthDataConsent: { findFirst: async () => ({ version: HEALTH_DATA_CONSENT_VERSION, granted: options.consent !== false, createdAt: new Date() }) },
    user: {
      findUniqueOrThrow: async () => ({ id: "student", name: "นักศึกษา ตัวอย่าง" }),
      findMany: async () => [user("staff1"), user("staff2")],
    },
    studentAdvisorAssignment: { findFirst: async () => ({ advisor: user("advisor") }) },
    caseReferral: {
      findFirst: async ({ where }) => {
        if (where.sourceType) return options.open ? { id: "old", status: "PENDING", createdAt: new Date(), studentRequestChannel: "ONLINE", acceptedBy: null } : null;
        return options.carer ? { id: "current", staffNote: null, acceptedBy: user("staff1") } : null;
      },
      create: async ({ data }) => { cases.push(data); return { id: "new", status: "PENDING", createdAt: new Date(0), studentRequestChannel: data.studentRequestChannel, acceptedBy: null }; },
      update: async ({ data }) => { cases.push(data); return {}; },
    },
    alert: { createMany: async ({ data }) => { alerts.push(...data); return { count: data.length }; } },
  });
  return { tx, alerts, cases };
}
const input = developmentRequestSchema.parse({ preferredChannel: "IN_PERSON", note: secret });

test("คำขอใหม่เปิดเคส แจ้งทั้งทีมและที่ปรึกษา โดยไม่ใส่ข้อความของนักศึกษา", async () => {
  const { tx, alerts, cases } = fixture();
  const result = await createDevelopmentRequest(tx, "student", input);
  assert.equal(result.kind, "created");
  assert.equal(cases[0].studentRequestNote, secret);
  assert.deepEqual(alerts.map(({ recipientUserId }) => recipientUserId), ["staff1", "staff2", "advisor"]);
  assert.equal(JSON.stringify(alerts).includes(secret), false);
  assert.equal(result.kind === "created" && result.request.canCancel, true);
});

test("มีคนดูแลอยู่แล้วส่งถึงคนนั้นแทนการเปิดเคสซ้ำ", async () => {
  const { tx, alerts, cases } = fixture({ carer: true });
  assert.equal((await createDevelopmentRequest(tx, "student", input)).kind, "forwarded");
  assert.deepEqual(alerts.map(({ recipientUserId }) => recipientUserId), ["staff1"]);
  assert.match(cases[0].staffNote, /นักศึกษาขอนัดเอง/);
  assert.equal(cases.length, 1);
});

test("ไม่รับคำขอซ้ำ และไม่บันทึกเมื่อยังไม่ยินยอม", async () => {
  const repeated = fixture({ open: true });
  assert.deepEqual(await createDevelopmentRequest(repeated.tx, "student", input), { kind: "conflict" });
  const denied = fixture({ consent: false });
  await assert.rejects(createDevelopmentRequest(denied.tx, "student", input));
  assert.deepEqual([...repeated.cases, ...denied.cases, ...denied.alerts], []);
});

test("แจ้งเพื่อทราบครั้งเดียวต่อคน แม้เป็นทั้งที่ปรึกษาและเจ้าหน้าที่", async () => {
  const { tx, alerts } = fixture();
  await notifyCareTeamOfRequest(tx, {
    requestId: "r", student: { id: "student", name: "นักศึกษา ตัวอย่าง" }, requested: "ผู้เชี่ยวชาญ", exceptIds: ["staff2"], parties: ["ADVISOR", "STUDENT_DEVELOPMENT"],
  });
  assert.deepEqual(alerts.map(({ recipientUserId }) => recipientUserId), ["advisor", "staff1"]);
});

test("ยกเลิกได้เฉพาะคำขอของตนที่ยังไม่มีผู้รับ และปิดแจ้งเตือน", async () => {
  const closed: any[] = [];
  const db = (count: number) => fakeDb<Tx>({
    caseReferral: { updateMany: async ({ where }) => { assert.equal(where.studentId, "student"); assert.equal(where.status, "PENDING"); return { count }; } },
    alert: { updateMany: async ({ data }) => { closed.push(data.status); return { count: 1 }; } },
  });
  assert.equal(await cancelDevelopmentRequest(db(0), "student", "r"), false);
  assert.deepEqual(closed, []);
  assert.equal(await cancelDevelopmentRequest(db(1), "student", "r"), true);
  assert.deepEqual(closed, ["CLOSED"]);
});
