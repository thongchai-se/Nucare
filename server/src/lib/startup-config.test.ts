import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, it } from "node:test";
import { assertRequiredConfiguration } from "./startup-config";

describe("assertRequiredConfiguration production secrets", () => {
  beforeEach((t) => {
    const previous = process.env;
    t.after(() => { process.env = previous; });
    process.env = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://fixture@127.0.0.1:1/nucare_test",
      JWT_ACCESS_SECRET: randomBytes(48).toString("base64"),
      JWT_REFRESH_SECRET: randomBytes(48).toString("base64"),
      FIELD_ENCRYPTION_KEYS: `fixture:${randomBytes(32).toString("base64")}`,
      EMAIL_PROVIDER: "smtp",
      SMTP_HOST: "smtp.example.test",
      SMTP_USER: "fixture@example.test",
      SMTP_PASS: "fixture",
    };
  });

  it("rejects a JWT secret shorter than 32 characters", () => {
    process.env.JWT_ACCESS_SECRET = "a".repeat(31);
    assert.throws(assertRequiredConfiguration, /JWT_ACCESS_SECRET .* Must be at least 32 characters$/);
  });

  it("rejects every published JWT example in either variable, even after copying its contents", () => {
    const examplesPath = join(__dirname, "../../../secrets/examples");
    const examples = readdirSync(examplesPath).filter((file) => /^jwt_.*\.example\.txt$/.test(file));
    assert.ok(examples.length > 0);
    for (const file of examples) {
      const secret = readFileSync(join(examplesPath, file), "utf8").trim();
      for (const name of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"]) {
        const previous = process.env[name];
        process.env[name] = ` ${secret}\n`;
        assert.throws(assertRequiredConfiguration, new RegExp(`^Error: ${name} .* Must not use a published example secret$`));
        process.env[name] = previous;
      }
    }
  });

  it("rejects whole-value placeholders after trimming and regardless of case", () => {
    for (const placeholder of ["change-me", "example", "replace", "secret"]) {
      process.env.JWT_REFRESH_SECRET = ` ${placeholder.toUpperCase()} `;
      assert.throws(assertRequiredConfiguration, /JWT_REFRESH_SECRET .* Must not use a placeholder$/);
    }
  });

  it("rejects reuse between access and refresh, after trimming", () => {
    process.env.JWT_REFRESH_SECRET = ` ${process.env.JWT_ACCESS_SECRET} `;
    assert.throws(assertRequiredConfiguration, /JWT_ACCESS_SECRET และ JWT_REFRESH_SECRET .* Must be different$/);
  });

  it("rejects a secret file in the examples directory", () => {
    process.env.JWT_ACCESS_SECRET_FILE = "./secrets/examples/renamed.txt";
    assert.throws(assertRequiredConfiguration, /JWT_ACCESS_SECRET_FILE .* Must not point to an example secret file$/);
  });

  it("rejects an example filename outside the examples directory", () => {
    process.env.DATABASE_URL_SECRET_FILE = "./secrets/database_url.example.txt";
    assert.throws(assertRequiredConfiguration, /DATABASE_URL_SECRET_FILE .* Must not point to an example secret file$/);
  });

  it("rejects a Compose host example path and names its configuration variable", () => {
    process.env.NUCARE_SMTP_PASSWORD_SECRET_FILE_SOURCE = ".\\secrets\\examples\\password.txt";
    assert.throws(assertRequiredConfiguration, /NUCARE_SMTP_PASSWORD_SECRET_FILE .* Must not point to an example secret file$/);
  });

  it("accepts distinct production JWT secrets and real-file paths", () => {
    process.env.JWT_ACCESS_SECRET = `secret-${process.env.JWT_ACCESS_SECRET}`;
    process.env.JWT_REFRESH_SECRET_FILE = "/run/secrets/jwt_refresh_secret";
    process.env.NUCARE_JWT_REFRESH_SECRET_FILE_SOURCE = "./secrets/jwt_refresh_secret.txt";
    assert.doesNotThrow(assertRequiredConfiguration);
  });

  it("requires a valid field encryption key in production", () => {
    delete process.env.FIELD_ENCRYPTION_KEYS;
    assert.throws(assertRequiredConfiguration, /FIELD_ENCRYPTION_KEYS.*required/);
    process.env.FIELD_ENCRYPTION_KEYS = `fixture:${randomBytes(31).toString("base64")}`;
    assert.throws(assertRequiredConfiguration, /32-byte keys/);
  });

  it("allows production startup when email is unconfigured (disabled with warning)", () => {
    delete process.env.EMAIL_PROVIDER;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    assert.doesNotThrow(assertRequiredConfiguration);
  });

  it("permits development fixtures", () => {
    process.env.NODE_ENV = "development";
    delete process.env.FIELD_ENCRYPTION_KEYS;
    process.env.JWT_ACCESS_SECRET = "example";
    process.env.JWT_REFRESH_SECRET = "example";
    process.env.JWT_ACCESS_SECRET_FILE = "./secrets/examples/jwt_access_secret.example.txt";
    assert.doesNotThrow(assertRequiredConfiguration);
  });
});
