import assert from "node:assert/strict";
import { test } from "node:test";
import { readPilotFeatures } from "./pilot-features";

test("sensitive pilot features require individual opt-in in production", () => {
  assert.deepEqual(readPilotFeatures({ NODE_ENV: "production" }), {
    executiveDetailsEnabled: false,
    studentAiChatEnabled: false,
  });
  assert.deepEqual(readPilotFeatures({ NODE_ENV: "production", EXECUTIVE_DETAILS_ENABLED: "true", STUDENT_AI_CHAT_ENABLED: "on" }), {
    executiveDetailsEnabled: true,
    studentAiChatEnabled: false,
  });
});

test("local test fixtures can use the features and can explicitly disable them", () => {
  assert.equal(readPilotFeatures({ NODE_ENV: "test" }).studentAiChatEnabled, true);
  assert.equal(readPilotFeatures({ NODE_ENV: "test", STUDENT_AI_CHAT_ENABLED: "false" }).studentAiChatEnabled, false);
});
