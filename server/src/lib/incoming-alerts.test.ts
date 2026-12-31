import assert from "node:assert/strict";
import { it } from "node:test";
import { AlertType } from "@prisma/client";
import { withReporterName } from "./incoming-alerts";

it("names the reporter only for observations and care requests", () => {
  const actor = { name: "ผู้แจ้ง" };
  const name = (type: AlertType, sourceType: string | null) => withReporterName({ type, sourceType, actor }).reporterName;
  assert.equal(name(AlertType.BEHAVIOR_REPORTED, null), "ผู้แจ้ง");
  assert.equal(name(AlertType.ADVISOR_FOLLOW_UP, "StudentCareCoordination"), "ผู้แจ้ง");
  assert.equal(name(AlertType.ADVISOR_FOLLOW_UP, "ConsultationRequest"), null);
  assert.ok(!("actor" in withReporterName({ type: AlertType.SOS_OPENED, sourceType: null, actor })));
});
