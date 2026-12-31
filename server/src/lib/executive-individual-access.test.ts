import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import {
  auditExecutiveIndividualRequest,
  executiveRouteOf,
  omitGuardianPhone,
  writeExecutiveIndividualAudit,
} from "./executive-individual-access";

type AuditRow = {
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  description: string;
  ipAddress: string | null;
};

const fakeAuditDb = () => {
  const rows: AuditRow[] = [];
  return {
    rows,
    db: {
      auditLog: {
        create: async ({ data }: { data: AuditRow }) => {
          rows.push(data);
          return data;
        },
      },
    } as never,
  };
};

describe("executive individual access", () => {
  it("EXA-01 บันทึก audit ของ dossier: actor, studentId, route และ op", async () => {
    const { rows, db } = fakeAuditDb();
    await writeExecutiveIndividualAudit(
      {
        actorUserId: "exec-1",
        studentId: "stu-1",
        action: "executive.student-detail.view",
        op: "view_sensitive_detail",
        route: "/api/executive/students/:studentUserId",
        ipAddress: "10.0.0.1",
      },
      db
    );

    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.actorUserId, "exec-1");
    assert.equal(rows[0]?.entityType, "User");
    assert.equal(rows[0]?.entityId, "stu-1");
    assert.equal(rows[0]?.action, "executive.student-detail.view");
    assert.equal(rows[0]?.ipAddress, "10.0.0.1");
    assert.match(rows[0]?.description ?? "", /studentId=stu-1/);
    assert.match(rows[0]?.description ?? "", /route=\/api\/executive\/students\/:studentUserId/);
    assert.match(rows[0]?.description ?? "", /op=view_sensitive_detail/);
  });

  it("EXA-02 บันทึก audit ของการส่งออกด้วย action แยกจากการเปิดดู", async () => {
    const { rows, db } = fakeAuditDb();
    await writeExecutiveIndividualAudit(
      {
        actorUserId: "exec-1",
        studentId: "stu-2",
        action: "executive.assessment-history.export",
        op: "export_assessment_scores",
        route: "/api/executive/students/:studentUserId/assessment-history/export",
      },
      db
    );
    assert.equal(rows[0]?.action, "executive.assessment-history.export");
    assert.equal(rows[0]?.ipAddress, null);
    assert.match(rows[0]?.description ?? "", /export_assessment_scores/);
  });

  it("EXA-03 เขียน audit ไม่สำเร็จต้อง reject เพื่อไม่ให้ controller ส่งข้อมูลออก", async () => {
    const db = {
      auditLog: {
        create: async () => {
          throw new Error("db down");
        },
      },
    } as never;
    await assert.rejects(
      writeExecutiveIndividualAudit(
        {
          actorUserId: "exec-1",
          studentId: "stu-1",
          action: "executive.student-detail.view",
          op: "view_sensitive_detail",
          route: "/api/executive/students/:studentUserId",
        },
        db
      ),
      /db down/
    );
  });

  it("EXA-04 omitGuardianPhone ตัดเบอร์ผู้ปกครองแต่คงฟิลด์อื่น", () => {
    const card = { id: "stu-1", name: "นักศึกษา", phone: "0811111111", guardianPhone: "0899999999" };
    const redacted = omitGuardianPhone(card);
    assert.equal("guardianPhone" in redacted, false);
    assert.equal(JSON.stringify(redacted).includes("0899999999"), false);
    assert.equal(redacted.name, "นักศึกษา");
  });

  it("EXA-05 executiveRouteOf รวม baseUrl กับ route pattern", () => {
    assert.equal(
      executiveRouteOf({
        baseUrl: "/api/executive",
        route: { path: "/students/:studentUserId" },
      } as never),
      "/api/executive/students/:studentUserId"
    );
    assert.equal(executiveRouteOf({ baseUrl: "/api/executive", route: undefined } as never), "/api/executive");
  });
});

describe("auditExecutiveIndividualRequest", () => {
  it("EXA-06 ดึง route และ IP จากคำขอไปบันทึก", async (t) => {
    const rows: any[] = [];
    useFakePrisma(t, { auditLog: { create: async (args) => { rows.push(args.data); return args.data; } } });
    await auditExecutiveIndividualRequest(
      { baseUrl: "/api/executive", route: { path: "/students/:studentUserId" }, ip: "10.0.0.2", socket: {} } as never,
      { actorUserId: "exec-1", studentId: "stu-1", action: "executive.student-detail.view", op: "view_dossier" }
    );
    assert.equal(rows[0]?.ipAddress, "10.0.0.2");
    assert.equal(rows[0]?.entityId, "stu-1");
    assert.match(rows[0]?.description ?? "", /route=\/api\/executive\/students\/:studentUserId/);
  });
});
