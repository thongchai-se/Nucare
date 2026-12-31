import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import { fakeDb, useFakePrisma } from "../test-support/fake-prisma";
import { dueScreenings, handOverScreening, screeningsMissingAdvisor } from "./high-risk-screening-notify";

const now = new Date("2026-12-19T09:00:00Z");
const source = { studentId: "student", sourceType: "SurveyResponse" as const, sourceId: "result" };

describe("screening queues", () => {
  it("HRS-N10 คิวครบกำหนดจำกัดหนึ่งร้อยกลุ่มและเริ่มต่อจากกลุ่มล่าสุด", async (t) => {
    const queries: Prisma.Sql[] = [];
    useFakePrisma(t, { $queryRaw: (async (strings: TemplateStringsArray, ...values: unknown[]) => {
      queries.push(Prisma.sql(strings, ...values));
      return [source];
    }) as never });
    assert.deepEqual(await dueScreenings(now, 3_600_000), [source]);
    await dueScreenings(now, 3_600_000, { ...source, sourceId: "cursor-id" });
    assert.match(queries[0].sql, /LIMIT 100/);
    assert.ok(!queries[0].values.includes("cursor-id"));
    assert.ok(queries[1].values.includes("cursor-id"));
    assert.ok(queries[0].values.some((value) => value instanceof Date && +value === +now - 3_600_000));
  });

  it("HRS-N11 ผลที่ที่ปรึกษาปัจจุบันยังไม่ได้รับแจ้งถูกคืนจากคิว", async (t) => {
    let query!: Prisma.Sql;
    useFakePrisma(t, { $queryRaw: (async (strings: TemplateStringsArray, ...values: unknown[]) => {
      query = Prisma.sql(strings, ...values);
      return [source];
    }) as never });
    assert.deepEqual(await screeningsMissingAdvisor(now), [source]);
    assert.match(query.sql, /NOT EXISTS \(SELECT 1 FROM "Alert" k WHERE k\."recipientUserId" = s\."advisorId"/);
    assert.match(query.sql, /u\."isActive"/);
  });

  it("HRS-N12 ไม่มีแจ้งเตือนเดิมจะไม่ส่งมอบ", async () => {
    const tx = fakeDb<Prisma.TransactionClient>({ $queryRaw: (async () => []) as never, alert: {}, studentAdvisorAssignment: {} });
    assert.equal(await handOverScreening(tx, source, now), undefined);
  });
});
