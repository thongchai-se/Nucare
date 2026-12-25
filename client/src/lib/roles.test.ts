import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canManageStaffProfile } from "./roles";
import type { Role } from "../types/auth";

const account = (...roles: Role[]) => ({ role: roles[0], roles });

describe("canManageStaffProfile", () => {
  it("keeps the profile menu for staff who also hold the admin role", () => {
    assert.equal(canManageStaffProfile(account("ADVISOR")), true);
    assert.equal(canManageStaffProfile(account("ADMIN", "ADVISOR")), true);
    assert.equal(canManageStaffProfile(account("EXECUTIVE", "ADMIN")), true);
  });

  it("hides it from admin-only accounts, students and signed-out visitors", () => {
    assert.equal(canManageStaffProfile(account("ADMIN")), false);
    assert.equal(canManageStaffProfile(account("STUDENT")), false);
    assert.equal(canManageStaffProfile(null), false);
  });
});
