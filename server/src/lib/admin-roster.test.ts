import assert from "node:assert/strict";
import { test } from "node:test";
import { Role } from "@prisma/client";
import { adminRosterQuerySchema, buildAdminRosterWhere } from "./admin-roster";
import { buildUserHasRoleWhere } from "./roles";

test("accepts bounded pages and rejects incompatible or repeated filters", () => {
  assert.deepEqual(adminRosterQuerySchema.parse({ directory: "students", page: "3", year: "2" }), {
    directory: "students", page: 3, pageSize: 16, year: 2,
  });
  for (const filters of [{ page: 0 }, { page: Infinity }, { pageSize: 101 }, { page: ["1", "2"] }, { role: "ADVISOR" }]) {
    assert.equal(adminRosterQuerySchema.safeParse({ directory: "students", ...filters }).success, false);
  }
});

test("staff filter considers both primary and additional roles within the staff directory", () => {
  const query = adminRosterQuerySchema.parse({ directory: "staff", role: "ADVISOR", status: "inactive" });
  assert.deepEqual(buildAdminRosterWhere(query, "owner"), {
    AND: [{ id: { not: "owner" } }, { isActive: false }, { role: { not: Role.STUDENT } }, buildUserHasRoleWhere(Role.ADVISOR)],
  });
});

test("normalizes complete student IDs and escapes SQL wildcard characters in literal search", () => {
  const studentIdQuery = adminRosterQuerySchema.parse({ directory: "students", search: "6633806966" });
  assert.match(JSON.stringify(buildAdminRosterWhere(studentIdQuery, "owner")), /663380696-6/);
  const wildcardQuery = adminRosterQuerySchema.parse({ directory: "students", search: "a%_b" });
  assert.match(JSON.stringify(buildAdminRosterWhere(wildcardQuery, "owner")), /a\\\\%\\\\_b/);
});
