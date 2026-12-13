import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getSecurityRedFlagSeverity,
  isCriticalSecurityRedFlag,
  isSecurityRedFlagAction,
  isSensitiveAdminPath,
  sanitizeAuditPath,
  shouldWriteThrottledAudit,
} from "./security-red-flag";

describe("security red flag", () => {
  it("SRF-01 จัดหมวด CRITICAL / HIGH / MEDIUM", () => {
    assert.equal(getSecurityRedFlagSeverity("auth.refresh.reuse-detected"), "CRITICAL");
    assert.equal(getSecurityRedFlagSeverity("security.privilege-probe"), "CRITICAL");
    assert.equal(getSecurityRedFlagSeverity("security.rate-limit"), "HIGH");
    assert.equal(getSecurityRedFlagSeverity("security.authz-denied"), "HIGH");
    assert.equal(getSecurityRedFlagSeverity("auth.login.failed"), "MEDIUM");
    assert.equal(getSecurityRedFlagSeverity("auth.login.success"), null);
  });

  it("SRF-02 isSecurityRedFlag / isCritical", () => {
    assert.equal(isSecurityRedFlagAction("auth.login.failed"), true);
    assert.equal(isSecurityRedFlagAction("admin.student.create"), false);
    assert.equal(isCriticalSecurityRedFlag("security.privilege-probe"), true);
    assert.equal(isCriticalSecurityRedFlag("auth.login.failed"), false);
  });

  it("SRF-03 path อ่อนไหวและ sanitize", () => {
    assert.equal(isSensitiveAdminPath("/api/admin/users"), true);
    assert.equal(isSensitiveAdminPath("/api/executive/overview"), true);
    assert.equal(isSensitiveAdminPath("/api/student-development/surveys/example/responses/export"), true);
    assert.equal(isSensitiveAdminPath("/api/student-development/site-media/example/photos"), true);
    assert.equal(isSensitiveAdminPath("/api/student-development/announcements?view=public"), true);
    assert.equal(isSensitiveAdminPath("/api/student-development/dashboard"), false);
    assert.equal(isSensitiveAdminPath("/api/student/dashboard"), false);
    assert.equal(sanitizeAuditPath("/api/admin/users?x=1#y"), "/api/admin/users");
  });

  it("SRF-04 throttle เขียน audit ภายในหน้าต่างเวลา", () => {
    const map = new Map<string, number>();
    assert.equal(shouldWriteThrottledAudit("k", 1000, 1000, map), true);
    assert.equal(shouldWriteThrottledAudit("k", 1000, 1500, map), false);
    assert.equal(shouldWriteThrottledAudit("k", 1000, 2100, map), true);
  });

  it("SRF-05 ล้างรายการ throttle ที่หมดอายุ (TTL eviction) และคุมเพดานขนาดสูงสุด", () => {
    const map = new Map<string, number>();
    // TTL eviction
    assert.equal(shouldWriteThrottledAudit("old-1", 1000, 1000, map, 10), true);
    assert.equal(shouldWriteThrottledAudit("old-2", 1000, 1200, map, 10), true);
    assert.equal(map.size, 2);
    // เลื่อนเวลาเกิน windowMs — รายการเก่าต้องถูกลบออกอัตโนมัติ
    assert.equal(shouldWriteThrottledAudit("fresh-1", 1000, 2500, map, 10), true);
    assert.equal(map.has("old-1"), false);
    assert.equal(map.has("old-2"), false);
    assert.equal(map.size, 1);

    // Size cap eviction (แม้ยังไม่หมดอายุ ต้องไม่โตเกินเพดาน)
    const capped = new Map<string, number>();
    for (let i = 1; i <= 10; i += 1) {
      assert.equal(shouldWriteThrottledAudit(`ip-${i}`, 60_000, 1000 + i, capped, 3), true);
      assert.ok(capped.size <= 3);
    }
    assert.equal(capped.size, 3);
    assert.equal(capped.has("ip-1"), false);
    assert.equal(capped.has("ip-8"), true);
    assert.equal(capped.has("ip-9"), true);
    assert.equal(capped.has("ip-10"), true);
  });
});
