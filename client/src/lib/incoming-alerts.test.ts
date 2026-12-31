import assert from "node:assert/strict";
import { it } from "node:test";
import { incomingSource, incomingSourceText } from "./incoming-alerts";

const source = (type: string, sourceType: string | null, priority = "MEDIUM") => incomingSource({ type, sourceType, priority });

it("separates the three places a report can come from", () => {
  assert.equal(source("BEHAVIOR_REPORTED", null), "teacher");
  assert.equal(source("BEHAVIOR_REPORTED", "BehaviorRecord"), "teacher");
  assert.equal(source("ADVISOR_FOLLOW_UP", "StudentCareCoordination"), "development");
  assert.equal(source("ADVISOR_FOLLOW_UP", "StudentWellnessTrend", "CRITICAL"), "chat");
});

it("leaves out alerts that belong to other menus", () => {
  assert.equal(source("ADVISOR_FOLLOW_UP", "ConsultationRequest"), null);
  assert.equal(source("ADVISOR_FOLLOW_UP", "StudentWellnessTrend"), null);
  assert.equal(source("HIGH_RISK_SCREENING", "SurveyResponse", "CRITICAL"), null);
});

it("shows the reporter only when known", () => {
  assert.equal(incomingSourceText("teacher", "อ.ก"), "ข้อสังเกตจากอาจารย์ · อ.ก");
  assert.equal(incomingSourceText("chat", null), "ระบบพบจากแชท AI");
});
