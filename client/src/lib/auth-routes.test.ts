import assert from "node:assert/strict";
import { it } from "node:test";
import { getLoginPath, getPostLoginPath, getSafeNextPath, UNAUTHENTICATED_PATH } from "./auth-routes";
import type { User } from "../types/auth";

const student: Pick<User, "role" | "roles"> = { role: "STUDENT", roles: ["STUDENT"] };
const admin: Pick<User, "role" | "roles"> = { role: "ADMIN", roles: ["ADMIN"] };

it("keeps the selected page, complete query and hash on protected routes", () => {
  const target = "/student/advisor?panel=help&reference=a?b#emergency-help";
  assert.equal(getSafeNextPath(target), target);
  assert.equal(getSafeNextPath(`/dashboard${target}`), target);
  assert.equal(getPostLoginPath(target, student), target);
});

it("rejects external, public and unrecognized destinations", () => {
  for (const invalid of [null, "student/advisor", "https://example.invalid/student", "//example.invalid/student", "/\\example.invalid/student", "/student/../activities", "/studentish", "/dashboard", "/?auth=login"]) {
    assert.equal(getSafeNextPath(invalid), null, String(invalid));
  }
});

it("encodes the selected page when sign-in is required again", () => {
  const target = "/student/advisor?panel=help#emergency-help";
  const login = new URL(getLoginPath(target), "https://app.example.invalid");
  assert.equal(login.pathname, "/");
  assert.equal(login.searchParams.get("auth"), "login");
  assert.equal(login.searchParams.get("next"), target);
  assert.equal(login.hash, "");
  assert.equal(getLoginPath(), UNAUTHENTICATED_PATH);
  assert.equal(getLoginPath("/activities"), UNAUTHENTICATED_PATH);
});

it("uses the role dashboard when the selected route is missing or belongs to a different role", () => {
  assert.equal(getPostLoginPath(null, student), "/student");
  assert.equal(getPostLoginPath("/admin", student), "/student");
  assert.equal(getPostLoginPath("/student/advisor", admin), "/admin");
  assert.equal(getPostLoginPath("/student-development", student), "/student");
});

it("honors an assigned secondary role and the legacy instructor route", () => {
  const staff: Pick<User, "role" | "roles"> = { role: "ADMIN", roles: ["ADMIN", "ADVISOR"] };
  assert.equal(getPostLoginPath("/advisor?view=calendar", staff), "/advisor?view=calendar");
  assert.equal(getPostLoginPath("/instructor", staff), "/instructor");
});
