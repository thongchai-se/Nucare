import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assertFacultyAuthTransport, resolveAuthCookieSecure } from "./auth-cookie";

describe("resolveAuthCookieSecure", () => {
  it("defaults to true in production when AUTH_COOKIE_SECURE is unset", () => {
    assert.equal(resolveAuthCookieSecure({ NODE_ENV: "production" }), true);
  });

  it("defaults to false outside production when AUTH_COOKIE_SECURE is unset", () => {
    assert.equal(resolveAuthCookieSecure({ NODE_ENV: "development" }), false);
  });

  it("rejects AUTH_COOKIE_SECURE=false in production without allow-insecure flag", () => {
    assert.equal(
      resolveAuthCookieSecure({ NODE_ENV: "production", AUTH_COOKIE_SECURE: "false" }),
      true
    );
  });

  it("allows AUTH_COOKIE_SECURE=false only with AUTH_COOKIE_ALLOW_INSECURE=true", () => {
    assert.equal(
      resolveAuthCookieSecure({
        NODE_ENV: "production",
        AUTH_COOKIE_SECURE: "false",
        AUTH_COOKIE_ALLOW_INSECURE: "true",
      }),
      false
    );
  });

  it("allows AUTH_COOKIE_SECURE=true even outside production", () => {
    assert.equal(
      resolveAuthCookieSecure({ NODE_ENV: "development", AUTH_COOKIE_SECURE: "true" }),
      true
    );
  });
});

describe("assertFacultyAuthTransport", () => {
  const secure = {
    NODE_ENV: "production",
    FACULTY_PUBLIC_APP_ORIGIN: "https://nucare.example.org",
    CLIENT_ORIGIN: "https://nucare.example.org",
  };

  it("accepts HTTPS with default Secure cookies and skips other profiles", () => {
    assert.doesNotThrow(() => assertFacultyAuthTransport(secure));
    assert.doesNotThrow(() => assertFacultyAuthTransport({ NODE_ENV: "production" }));
  });

  it("rejects HTTPS with insecure cookie settings or any HTTP client origin", () => {
    const variants = [
      { AUTH_COOKIE_ALLOW_INSECURE: "true" },
      { CLIENT_ORIGIN: secure.CLIENT_ORIGIN + ",http://127.0.0.1:89" },
    ];
    for (const variant of variants) {
      assert.throws(() => assertFacultyAuthTransport({ ...secure, ...variant }), /requires Secure cookies/);
    }
  });

  it("rejects a missing public origin in the allowlist and a URL with a path", () => {
    assert.throws(() => assertFacultyAuthTransport({ ...secure, CLIENT_ORIGIN: "" }), /requires CLIENT_ORIGIN/);
    assert.throws(() => assertFacultyAuthTransport({
      ...secure,
      FACULTY_PUBLIC_APP_ORIGIN: secure.FACULTY_PUBLIC_APP_ORIGIN + "/login",
    }), /without a path/);
  });

  it("requires both explicit flags to allow the HTTP demo", () => {
    const demo = {
      NODE_ENV: "production",
      FACULTY_PUBLIC_APP_ORIGIN: "http://127.0.0.1:89",
      CLIENT_ORIGIN: "http://127.0.0.1:89",
    };
    for (const variant of [demo, { ...demo, AUTH_COOKIE_SECURE: "false" }]) {
      assert.throws(() => assertFacultyAuthTransport(variant), /HTTP demo requires/);
    }
    assert.doesNotThrow(() => assertFacultyAuthTransport({
      ...demo,
      AUTH_COOKIE_SECURE: "false",
      AUTH_COOKIE_ALLOW_INSECURE: "true",
    }));
  });

  it("restricts the HTTP demo to loopback origins and bind addresses", () => {
    const demo = {
      NODE_ENV: "production",
      FACULTY_PUBLIC_APP_ORIGIN: "http://127.0.0.1:89",
      CLIENT_ORIGIN: "http://127.0.0.1:89",
      AUTH_COOKIE_SECURE: "false",
      AUTH_COOKIE_ALLOW_INSECURE: "true",
    };
    for (const override of [
      { FACULTY_CLIENT_BIND_ADDRESS: "0.0.0.0" },
      { CLIENT_ORIGIN: demo.CLIENT_ORIGIN + ",http://192.0.2.10:89" },
      { FACULTY_PUBLIC_APP_ORIGIN: "http://nucare.example.org", CLIENT_ORIGIN: "http://nucare.example.org" },
    ]) {
      assert.throws(() => assertFacultyAuthTransport({ ...demo, ...override }), /loopback-only/);
    }
  });
});
