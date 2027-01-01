import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareCaseQueue, compareRiskPriority, formatLastAssessed } from "./risk-labels";

describe("risk labels", () => {
  it("orders risk levels from most to least urgent", () => {
    const levels = ["normal", "none", "high", "medium", "unknown"];
    assert.deepEqual([...levels].sort(compareRiskPriority), ["high", "medium", "none", "normal", "unknown"]);
  });

  it("puts urgent, high-risk and longest-waiting cases first", () => {
    const cases = [
      { id: "new-high", isUrgent: false, riskLevel: "high", createdAt: "2026-12-20T00:00:00Z" },
      { id: "old-high", isUrgent: false, riskLevel: "high", createdAt: "2026-12-04T00:00:00Z" },
      { id: "urgent", isUrgent: true, riskLevel: "medium", createdAt: "2026-12-21T00:00:00Z" },
      { id: "old-medium", isUrgent: false, riskLevel: "medium", createdAt: "2026-12-01T00:00:00Z" },
    ];
    assert.deepEqual(
      [...cases].sort(compareCaseQueue).map((item) => item.id),
      ["urgent", "old-high", "new-high", "old-medium"],
    );
  });

  it("formats the last assessment date without instrument codes", () => {
    assert.equal(formatLastAssessed(null), "ยังไม่เคยประเมิน");
    assert.equal(formatLastAssessed("not-a-date"), "ยังไม่เคยประเมิน");
    assert.match(formatLastAssessed("2026-12-12T03:00:00Z"), /^ประเมินเมื่อ 12 ธ\.ค\. 2569$/);
  });
});
