import assert from "node:assert/strict";
import { test } from "node:test";
import { bangkokCareDate, parseCareReportPeriod } from "./care-report-period";

test("report uses the Bangkok month and includes the last calendar day", () => {
  const now = new Date("2026-12-31T17:10:00Z");
  assert.equal(bangkokCareDate(now), "2027-01-01");
  assert.deepEqual(parseCareReportPeriod({}, now), {
    from: "2027-01-01", to: "2027-01-31",
    start: new Date("2026-12-31T17:00:00Z"), end: new Date("2027-01-31T17:00:00Z"),
  });
  assert.equal(parseCareReportPeriod({ from: "2028-02-29", to: "2028-02-29" })?.end?.toISOString(), "2028-02-29T17:00:00.000Z");
});

test("report rejects malformed, incomplete, reversed and mixed filters", () => {
  for (const query of [
    { from: "2026-02-29", to: "2026-03-02" }, { from: "2026-12-02" },
    { from: "2026-12-03", to: "2026-12-02" }, { period: "all", from: "2026-12-02" }, { studentId: "fixture" },
  ]) assert.equal(parseCareReportPeriod(query), null);
  assert.deepEqual(parseCareReportPeriod({ period: "all" }), { from: null, to: null, start: null, end: null });
});
