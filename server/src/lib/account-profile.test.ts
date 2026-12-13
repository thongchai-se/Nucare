import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Role } from "@prisma/client";
import { parseAccountProfileUpdate, profileAvatarAccessWhere } from "./account-profile";
import { getNameInitials, normalizePersonNameForRole } from "./name-prefix";

describe("account profile validation", () => {
  it("retains personal and academic titles while deriving initials from the name", () => {
    for (const [role, name, normalized] of [
      [Role.STUDENT, "นายสมชาย ใจดี", "นาย สมชาย ใจดี"],
      [Role.STUDENT, "นางสาวสมหญิง รักดี", "นางสาว สมหญิง รักดี"],
      [Role.ADVISOR, "อ.ดร.สมชาย ใจดี", "อ.ดร. สมชาย ใจดี"],
      [Role.INSTRUCTOR, "ร.ศ.ดร.สมชาย ใจดี", "รศ.ดร. สมชาย ใจดี"],
      [Role.EXECUTIVE, "ผ.ศ.ดร.สมชาย ใจดี", "ผศ.ดร. สมชาย ใจดี"],
    ] as const) {
      assert.equal(normalizePersonNameForRole(name, role), normalized);
      assert.equal(getNameInitials(name), getNameInitials(normalized));
    }
    assert.equal(getNameInitials("ร.ศ.ดร.สมชาย ใจดี"), "สจ");
  });

  it("supports partial updates and rejects user-supplied names, invalid phones, media and extra keys", () => {
    assert.deepEqual(parseAccountProfileUpdate({ phone: "081-234-5678" }), {
      ok: true, phone: "0812345678", image: undefined,
    });
    assert.deepEqual(parseAccountProfileUpdate({ phone: "", imageDataUrl: null }), {
      ok: true, phone: null, image: null,
    });
    assert.deepEqual(parseAccountProfileUpdate({ name: "นางสาว ทดสอบ", phone: "0812345678" }), {
      ok: false, message: "ติดต่อผู้ดูแลระบบเพื่อแก้ไขชื่อ",
    });
    for (const changes of [
      {}, { name: "นางสาว" }, { name: "1234" }, { phone: "081ab2345678" }, { phone: "12345" },
      { imageDataUrl: "data:image/svg+xml;base64,AAAA" },
      { imageDataUrl: "data:image/jpeg;base64,AAAA" }, { name: "ชื่อ ตัวอย่าง", role: "ADMIN" },
      { imageDataUrl: `data:image/png;base64,${"A".repeat(360000)}` },
    ]) {
      assert.equal(parseAccountProfileUpdate(changes).ok, false);
    }
  });

  it("only includes student-facing provider grants for student viewers", () => {
    assert.deepEqual(profileAvatarAccessWhere("owner", false).OR, [{ id: "owner" }]);
    const serialized = JSON.stringify(profileAvatarAccessWhere("owner", true));
    assert.match(serialized, /MENTAL_HEALTH/);
    assert.match(serialized, /"advisorAssignments":\{"some":\{"studentId":"owner","isActive":true\}\}/);
  });
});
