import assert from "node:assert/strict";
import test from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { writePrivilegeProbeSecurityAudit } from "./security-audit-write";

const request = (originalUrl: string, userId: string) => ({
  originalUrl, path: originalUrl, method: "GET", ip: "127.0.0.1", socket: {}, user: { userId, role: "STUDENT" },
}) as never;

test("บันทึกการเรียกเส้นทางสิทธิ์สูงครั้งเดียวในช่วง throttle และไม่เก็บ query", async (t) => {
  const previous = process.env.ALERT_WEBHOOK_URL;
  process.env.ALERT_WEBHOOK_URL = "";
  t.after(() => {
    if (previous === undefined) delete process.env.ALERT_WEBHOOK_URL;
    else process.env.ALERT_WEBHOOK_URL = previous;
  });
  const rows: any[] = [];
  useFakePrisma(t, { auditLog: { create: async ({ data }: any) => { rows.push(data); return data; } } });

  await writePrivilegeProbeSecurityAudit({ req: request("/api/admin/users?token=secret", "probe-1") });
  await writePrivilegeProbeSecurityAudit({ req: request("/api/admin/users", "probe-1") });
  await writePrivilegeProbeSecurityAudit({ req: request("/api/student/profile", "probe-1") });

  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].action, rows[0].actorUserId, rows[0].entityId], ["security.privilege-probe", "probe-1", "probe-1"]);
  assert.ok(rows[0].description.includes("/api/admin/users"));
  assert.equal(rows[0].description.includes("secret"), false);
});

test("เขียน audit ไม่สำเร็จต้องไม่ throw", async (t) => {
  let attempts = 0;
  useFakePrisma(t, { auditLog: { create: async () => { attempts += 1; throw new Error("down"); } } });
  await writePrivilegeProbeSecurityAudit({ req: request("/api/executive/overview", "probe-2") });
  assert.equal(attempts, 1);
});
