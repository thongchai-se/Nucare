import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createTemporaryPassword } from "./temporary-password";
import { isCurrentCredentialVersion, replaceAccountCredential } from "./account-credential";
import { changePasswordSchema } from "../controllers/auth.controller";
import type { Prisma } from "@prisma/client";

describe("auth local password surface (SSO-ready)", () => {
  it("APS-01 เปลี่ยนรหัสได้ด้วย session ของตนเองโดยไม่มี reset สาธารณะ", () => {
    const source = readFileSync(new URL("../routes/auth.routes.ts", import.meta.url), "utf8");
    assert.equal(source.includes("forgot-password"), false);
    assert.match(source, /"\/change-password", authenticateCredentialSession, changePasswordRateLimit, changePassword/);
    assert.equal(source.includes("reset-password"), false);
    assert.match(source, /\/login/);
  });

  it("APS-02 ยังสร้างรหัสชั่วคราวสำหรับบัญชีก่อน SSO ได้", () => {
    const password = createTemporaryPassword();
    assert.ok(password.length >= 16);
  });

  it("แอดมินไม่มีเส้นทางออกรหัสชั่วคราวใหม่ให้บัญชีเดิม", () => {
    const source = readFileSync(new URL("../routes/admin.routes.ts", import.meta.url), "utf8");
    assert.doesNotMatch(source, /temporary-password|issueTemporaryPassword/);
  });

  it("ตรวจรหัสใหม่ตามจำนวนไบต์และปฏิเสธฟิลด์ที่ไม่รู้จัก", () => {
    const payload = { currentPassword: "current-password", newPassword: "รหัส".repeat(3) };
    assert.equal(changePasswordSchema.safeParse(payload).success, true);
    assert.equal(changePasswordSchema.safeParse({ ...payload, newPassword: "ก".repeat(25) }).success, false);
    assert.equal(changePasswordSchema.safeParse({ ...payload, newPassword: " leading-space-password" }).success, false);
    assert.equal(changePasswordSchema.safeParse({ ...payload, userId: "other" }).success, false);
  });

  it("รองรับ token เดิมเฉพาะก่อนหมุนรหัสและปฏิเสธ token ที่ล้าสมัย", () => {
    assert.equal(isCurrentCredentialVersion(undefined, 0), true);
    assert.equal(isCurrentCredentialVersion(undefined, 1), false);
    assert.equal(isCurrentCredentialVersion(0, 1), false);
    assert.equal(isCurrentCredentialVersion(1, 1), true);
  });

  it("เพิกถอน refresh tokens และเขียน audit เมื่อแก้รหัสสำเร็จเท่านั้น", async () => {
    for (const count of [0, 1]) {
      const calls: string[] = [];
      const tx = {
        user: {
          async updateMany(args: Prisma.UserUpdateManyArgs) {
            assert.equal(args.where?.credentialVersion, 2);
            assert.equal(args.data.mustChangePassword, false);
            calls.push("password");
            return { count };
          },
        },
        refreshToken: { async deleteMany() { calls.push("refresh"); } },
        auditLog: {
          async create(args: Prisma.AuditLogCreateArgs) {
            assert.equal(args.data.actorUserId, "target");
            assert.equal(args.data.action, "auth.password-change");
            calls.push("audit");
          },
        },
      } as unknown as Prisma.TransactionClient;
      const updated = await replaceAccountCredential(tx, {
        userId: "target", expectedVersion: 2,
        passwordHash: "test-hash", ipAddress: null,
      });
      assert.equal(updated, count === 1);
      assert.deepEqual(calls, count === 1 ? ["password", "refresh", "audit"] : ["password"]);
    }
  });
});
