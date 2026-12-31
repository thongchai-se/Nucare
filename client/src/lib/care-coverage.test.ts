import assert from "node:assert/strict";
import { it } from "node:test";
import { careCoveragePercent, careCoverageText } from "./care-coverage";

it("shows the OKR 08 share with one decimal, and no percentage when nobody has a problem", () => {
  assert.equal(careCoveragePercent({ students: 3, cared: 2 }), "66.7%");
  assert.equal(careCoveragePercent({ students: 4, cared: 4 }), "100%");
  assert.equal(careCoveragePercent({ students: 5, cared: 0 }), "0%");
  assert.equal(careCoveragePercent({ students: 0, cared: 0 }), "–");
  assert.equal(careCoverageText({ students: 1200, cared: 1000 }), "1,000 จาก 1,200 คน");
  assert.match(careCoverageText({ students: 0, cared: 0 }), /ยังไม่มี/);
});
