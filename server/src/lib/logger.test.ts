import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createLogger,
  redactLogData,
  resolveLogLevel,
  scrubLogString,
  serializeSafeError,
} from "./logger";
import { runWithRequestContext } from "./request-context";

describe("structured logger & redaction", () => {
  it("writes single-line JSON with level, time, msg, requestId, and safe fields", () => {
    const lines: string[] = [];
    const log = createLogger({
      level: "info",
      pretty: false,
      write: (line) => lines.push(line),
      now: () => new Date("2026-12-13T10:00:00.000Z"),
    });

    runWithRequestContext("11111111-2222-3333-4444-555555555555", () => {
      log.info("http.request", { method: "GET", statusCode: 200 });
    });

    assert.equal(lines.length, 1);
    const parsed = JSON.parse(lines[0]) as Record<string, unknown>;
    assert.equal(parsed.level, "info");
    assert.equal(parsed.time, "2026-12-13T10:00:00.000Z");
    assert.equal(parsed.msg, "http.request");
    assert.equal(parsed.requestId, "11111111-2222-3333-4444-555555555555");
    assert.equal(parsed.method, "GET");
    assert.equal(parsed.statusCode, 200);
  });

  it("redacts secrets, tokens, passwords, message bodies, emails, and health text", () => {
    const lines: string[] = [];
    const log = createLogger({
      level: "debug",
      pretty: false,
      write: (line) => lines.push(line),
    });

    log.warn("auth.attempt", {
      password: "super-secret-password",
      accessToken: "eyJhbGciOiJIUzI1NiJ9.payload1234.sig12345678",
      authorization: "Bearer secret_token_123",
      cookie: "accessToken=abc; refreshToken=xyz",
      email: "student@kku.ac.th",
      body: "sensitive message body",
      healthText: "รู้สึกเครียดมากนอนไม่หลับ",
      clinicalNote: "private note",
      nested: {
        smtpSecret: "mail-secret",
        safeCount: 3,
      },
      safeFlag: true,
    });

    assert.equal(lines.length, 1);
    const raw = lines[0];
    assert.doesNotMatch(raw, /super-secret-password/);
    assert.doesNotMatch(raw, /eyJhbGci/);
    assert.doesNotMatch(raw, /secret_token_123/);
    assert.doesNotMatch(raw, /accessToken=abc/);
    assert.doesNotMatch(raw, /student@kku\.ac\.th/);
    assert.doesNotMatch(raw, /sensitive message body/);
    assert.doesNotMatch(raw, /รู้สึกเครียด/);
    assert.doesNotMatch(raw, /private note/);
    assert.doesNotMatch(raw, /mail-secret/);

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    assert.equal(parsed.password, "[REDACTED]");
    assert.equal(parsed.accessToken, "[REDACTED]");
    assert.equal(parsed.healthText, "[REDACTED]");
    assert.equal(parsed.safeFlag, true);
    assert.deepEqual(parsed.nested, { smtpSecret: "[REDACTED]", safeCount: 3 });
  });

  it("scrubs bearer tokens, JWTs, DB URL credentials, and emails from strings and errors without leaking stacks", () => {
    const scrubbed = scrubLogString(
      "Failed for user@example.com with Bearer abc.def and postgresql://admin:pw123@db:5432/nucare"
    );
    assert.doesNotMatch(scrubbed, /user@example\.com/);
    assert.doesNotMatch(scrubbed, /abc\.def/);
    assert.doesNotMatch(scrubbed, /admin:pw123/);
    assert.match(scrubbed, /\[REDACTED_EMAIL\]/);
    assert.match(scrubbed, /Bearer \[REDACTED\]/);
    assert.match(scrubbed, /postgresql:\/\/\[REDACTED\]@db:5432/);

    const err = Object.assign(new Error("DB error for a@b.com"), { code: "P1001" });
    const serialized = serializeSafeError(err);
    assert.equal(serialized.name, "Error");
    assert.equal(serialized.code, "P1001");
    assert.equal(serialized.stack, undefined);
    assert.doesNotMatch(String(serialized.message), /a@b\.com/);
  });

  it("handles circular references and respects log level filtering", () => {
    const circular: Record<string, unknown> = { ok: true };
    circular.self = circular;
    const redacted = redactLogData(circular) as Record<string, unknown>;
    assert.equal(redacted.self, "[CIRCULAR]");

    const lines: string[] = [];
    const log = createLogger({
      level: "warn",
      pretty: true,
      write: (line) => lines.push(line),
    });
    log.debug("skip");
    log.info("skip");
    log.warn("keep");
    assert.equal(lines.length, 1);
    assert.match(lines[0], /WARN keep/);

    assert.equal(resolveLogLevel({ LOG_LEVEL: "debug" }), "debug");
    assert.equal(resolveLogLevel({ NODE_ENV: "test" }), "silent");
    assert.equal(resolveLogLevel({ NODE_ENV: "production" }), "info");
  });
});
