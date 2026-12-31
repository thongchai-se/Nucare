import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { Prisma } from "@prisma/client";
import { useFakePrisma } from "../test-support/fake-prisma";
import { getCareOverview } from "./care-overview";
import { parseCareReportPeriod } from "./care-report-period";

const setup = (t: TestContext, rows: object[], sql: Prisma.Sql[] = []) => useFakePrisma(t, {
  $queryRaw: ((strings: TemplateStringsArray, ...values: unknown[]) => {
    sql.push(Prisma.sql(strings, ...values));
    return Promise.resolve(rows);
  }) as never,
});

describe("getCareOverview", () => {
  it("แปลงแถวจากฐานเป็นยอดแต่ละหมวด เรียงแบบสอบถามจากมากไปน้อย และส่งช่วงวันที่เข้าคำค้น", async (t) => {
    const sql: Prisma.Sql[] = [];
    setup(t, [
      { metric: "survey", key: "a", label: "แบบ ก", count: 1 },
      { metric: "survey", key: null, label: null, count: 5 },
      { metric: "sender", key: "ADVISOR", label: null, count: 3 },
      { metric: "consult", key: "development", label: null, count: 4 },
      { metric: "consult", key: "advisor", label: null, count: 2 },
      { metric: "extra", key: "studentToInstructor", label: null, count: 50 },
      { metric: "extra", key: "toTeacher", label: null, count: 9 },
      { metric: "specialist", key: "direct", label: null, count: 6 },
      { metric: "hospital", key: "chat", label: null, count: 7 },
    ], sql);
    const period = parseCareReportPeriod({ from: "2026-12-01", to: "2026-12-31" })!;
    const result = await getCareOverview(period);
    assert.deepEqual(result.period, { from: "2026-12-01", to: "2026-12-31" });
    assert.deepEqual(result.surveys.map((s) => [s.title, s.count]), [["ไม่พบแบบสอบถามต้นทาง", 5], ["แบบ ก", 1]]);
    assert.deepEqual(result.senders, { advisor: 3, instructor: 0, unknown: 0 });
    assert.deepEqual(result.instructorConsultations, { development: 4, advisor: 2 });
    assert.deepEqual(result.extra, { studentToInstructor: 50, toTeacher: 9 });
    // ยอดรวมคือ ①–⑤ ไม่รวมข้อมูลประกอบ
    assert.equal(result.total, 6 + 3 + 6 + 6 + 7);
    assert.deepEqual(result.specialist, { referral: 0, direct: 6, identifiedChat: 0 });
    assert.deepEqual(result.hospital, { case: 0, chat: 7 });
    assert.ok(sql[0]!.values.includes(period.start));
    assert.ok(sql[0]!.values.includes("2026-12-31"));
  });

  it("ช่วงทั้งหมดไม่จำกัดวันที่ และไม่มีข้อมูลเป็นศูนย์", async (t) => {
    const sql: Prisma.Sql[] = [];
    setup(t, [], sql);
    const result = await getCareOverview(parseCareReportPeriod({ period: "all" })!);
    assert.deepEqual(result.surveys, []);
    assert.deepEqual([result.instructorConsultations.development, result.total], [0, 0]);
    assert.equal(sql[0]!.values.some((value) => value instanceof Date), false);
  });
});
