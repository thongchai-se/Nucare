import assert from "node:assert/strict";
import { it } from "node:test";
import { readSmokeSettings, runFacultySmoke } from "./faculty-smoke";

const env = {
  NUCARE_STAGING_ORIGIN: "https://staging.example.invalid",
  NUCARE_STAGING_STUDENT_IDENTIFIER: "student@example.invalid",
  NUCARE_STAGING_STUDENT_PASSWORD: "student-fixture",
  NUCARE_STAGING_ADMIN_IDENTIFIER: "admin@example.invalid",
  NUCARE_STAGING_ADMIN_PASSWORD: "admin-fixture",
};

const settings = readSmokeSettings(env);

/** จำลอง responses ของ portal และจดเฉพาะชื่อเส้นทางกับวิธีเรียก */
function createFetchFixture(options: {
  secure?: boolean; redirectTo?: string; hsts?: string; noStore?: boolean;
  aiEnabled?: boolean; executiveEnabled?: boolean; gateCode?: string;
} = {}) {
  const calls: string[] = [];
  let role = "";
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, settings.origin);
    assert.equal(init?.redirect, "manual");
    const headers = new Headers(init?.headers);
    const cookie = headers.get("cookie");
    calls.push(`${init?.method} ${url.pathname}`);
    const privateJson = (value: object, status = 200) => Response.json(value, {
      status, headers: options.noStore === false ? {} : { "Cache-Control": "no-store" },
    });
    const sessionReply = () => {
      const responseHeaders = new Headers();
      const attributes = `; Path=/; SameSite=Lax; HttpOnly${options.secure === false ? "" : "; Secure"}`;
      responseHeaders.append("Set-Cookie", "accessToken=fixture" + attributes);
      responseHeaders.append("Set-Cookie", "refreshToken=fixture" + attributes);
      return Response.json({}, { headers: responseHeaders });
    };
    switch (url.pathname) {
      case "/":
        return Response.json({}, { headers: { "Strict-Transport-Security": options.hsts ?? "max-age=31536000; includeSubDomains" } });
      case "/admin":
      case "/executive":
        return Response.json({});
      case "/student":
        return cookie ? Response.json({}) : new Response(null, {
          status: 307, headers: { location: options.redirectTo ?? "/?auth=login" },
        });
      case "/api/health":
        return Response.json({ ok: true });
      case "/api/site-settings/public":
        return Response.json({
          maintenanceEnabled: false,
          studentAiChatEnabled: options.aiEnabled ?? false,
          executiveDetailsEnabled: options.executiveEnabled ?? false,
        });
      case "/api/student/dashboard":
        return privateJson({}, cookie ? 200 : 401);
      case "/api/executive/dashboard":
        assert.equal(role, "EXECUTIVE");
        return privateJson({});
      case "/api/student/chat/personas":
        assert.equal(role, "STUDENT");
        return privateJson({ code: options.gateCode ?? "FEATURE_DISABLED" }, 403);
      case "/api/executive/students":
      case "/api/executive/referrals":
        assert.equal(role, "EXECUTIVE");
        return privateJson({ code: options.gateCode ?? "FEATURE_DISABLED" }, 403);
      case "/api/auth/login": {
        assert.equal(headers.get("origin"), settings.origin);
        const account = JSON.parse(String(init?.body));
        role = account.identifier === settings.student.identifier ? "STUDENT"
          : account.identifier === settings.admin.identifier ? "ADMIN" : "EXECUTIVE";
        return sessionReply();
      }
      case "/api/auth/session":
        return privateJson({ user: { role, mustChangePassword: false } });
      case "/api/auth/refresh":
        return sessionReply();
      case "/api/admin/system/health":
        return privateJson({}, role === "ADMIN" ? 200 : 403);
      case "/api/auth/logout":
        return Response.json({});
      default:
        throw Error("Unexpected route");
    }
  };
  return { calls, fetcher };
}

it("accepts only an HTTPS origin and requires separate staging accounts", () => {
  for (const origin of ["http://staging.example.invalid", settings.origin + "/admin"]) {
    assert.throws(() => readSmokeSettings({ ...env, NUCARE_STAGING_ORIGIN: origin }), /HTTPS origin/);
  }
  assert.throws(() => readSmokeSettings({ ...env, NUCARE_STAGING_ADMIN_IDENTIFIER: settings.student.identifier }), /distinct/);
  assert.throws(() => readSmokeSettings({ ...env, NUCARE_STAGING_EXECUTIVE_IDENTIFIER: "executive@example.invalid" }), /EXECUTIVE/);
  assert.throws(() => readSmokeSettings({ ...env, NUCARE_STAGING_EXECUTIVE_IDENTIFIER: settings.admin.identifier.toUpperCase(), NUCARE_STAGING_EXECUTIVE_PASSWORD: "fixture" }), /distinct/);
});

it("checks both roles and ends both fixture sessions", async () => {
  const { calls, fetcher } = createFetchFixture();
  assert.equal((await runFacultySmoke(settings, fetcher)).length, 4);
  assert.equal(calls.filter((value) => value === "POST /api/auth/logout").length, 2);
  assert.equal(calls.filter((value) => value === "POST /api/auth/refresh").length, 2);
});

it("checks both executive personal detail endpoints and logs out the optional fixture", async () => {
  const withExecutive = readSmokeSettings({
    ...env, NUCARE_STAGING_EXECUTIVE_IDENTIFIER: "executive@example.invalid", NUCARE_STAGING_EXECUTIVE_PASSWORD: "executive-fixture",
  });
  const { calls, fetcher } = createFetchFixture();
  assert.match((await runFacultySmoke(withExecutive, fetcher)).at(-1) ?? "", /both API feature gates/);
  assert.ok(calls.includes("GET /api/executive/students") && calls.includes("GET /api/executive/referrals"));
  assert.equal(calls.filter((call) => call === "POST /api/auth/logout").length, 3);
});

it("rejects missing HSTS, cacheable private responses and enabled baseline privacy flags before login", async () => {
  for (const [options, error] of [
    [{ hsts: "max-age=0" }, /HSTS/], [{ noStore: false }, /no-store/],
    [{ aiEnabled: true }, /baseline pilot/], [{ executiveEnabled: true }, /baseline pilot/],
  ] as const) {
    const { calls, fetcher } = createFetchFixture(options);
    await assert.rejects(runFacultySmoke(settings, fetcher), error);
    assert.ok(!calls.includes("POST /api/auth/login"));
  }
});

it("rejects a generic forbidden response in place of a privacy gate and cleans up the session", async () => {
  const { calls, fetcher } = createFetchFixture({ gateCode: "FORBIDDEN" });
  await assert.rejects(runFacultySmoke(settings, fetcher), /server feature gate/);
  assert.equal(calls.filter((call) => call === "POST /api/auth/logout").length, 1);
});

it("stops before login when the public redirect leaves the staging origin", async () => {
  const { calls, fetcher } = createFetchFixture({ redirectTo: "https://outside.example.invalid/?auth=login" });
  await assert.rejects(runFacultySmoke(settings, fetcher), /same-origin login/);
  assert.equal(calls.some((value) => value.includes("/api/auth/login")), false);
});

it("rejects login cookies without Secure", async () => {
  const { fetcher } = createFetchFixture({ secure: false });
  await assert.rejects(runFacultySmoke(settings, fetcher), /invalid session cookie attributes/);
});
