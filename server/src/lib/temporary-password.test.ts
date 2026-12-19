import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createTemporaryPassword } from "./temporary-password";

describe("createTemporaryPassword", () => {
  it("TP-01 ได้สตริงยาวพอและไม่ซ้ำในชุดตัวอย่าง", () => {
    const samples = Array.from({ length: 20 }, () => createTemporaryPassword());
    for (const sample of samples) {
      assert.match(sample, /^[A-Za-z0-9_][A-Za-z0-9_-]{23}$/);
    }
    assert.equal(new Set(samples).size, samples.length);
  });
});
