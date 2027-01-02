import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import jwt from "jsonwebtoken";
import authRoutes from "../routes/auth.routes";
import { prisma } from "./prisma";
import { assertSsoReadyForEnvironment, getLoginMode, resetSsoClientCache } from "./sso";

const listen = (server: Server) => new Promise<string>((resolve) => {
  server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
});

type Account = {
  id: string; email: string | null; studentId: string | null; employeeId: string | null; isActive: boolean;
  ssoIssuer: string | null; ssoSubject: string | null; [key: string]: unknown;
};

const account = (id: string, fields: Partial<Account> = {}): Account => ({
  id, name: "Synthetic", email: `${id}@kkumail.example`, studentId: null, employeeId: null, isActive: true,
  ssoIssuer: null, ssoSubject: null, role: "STUDENT", additionalRoles: [], credentialVersion: 0,
  password: "unused", image: null, studyYear: null, section: null,
  createdAt: new Date(), updatedAt: new Date(), ...fields,
});

describe("SSO login", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const otherKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  const ec = generateKeyPairSync("ec", { namedCurve: "P-384" });
  const envNames = [
    "AUTH_LOGIN_MODE", "CLIENT_ORIGIN", "NODE_ENV", "OIDC_ISSUER_URL", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET",
    "OIDC_TRUST_EMAIL", "OIDC_STUDENT_ID_CLAIM", "OIDC_EMPLOYEE_ID_CLAIM", "OIDC_ALLOWED_EMAIL_DOMAINS",
    "JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET",
  ];
  const originalEnv = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
  const originals = {
    findUnique: prisma.user.findUnique, findMany: prisma.user.findMany, updateMany: prisma.user.updateMany,
    tokenDelete: prisma.refreshToken.deleteMany, tokenCreate: prisma.refreshToken.create,
    audit: prisma.auditLog.create, request: { ...prisma.accessRequest },
  };
  const codes = new Map<string, { nonce: string; challenge: string }>();
  let provider: Server, app: Server, issuer: string, base: string;
  let claims: Record<string, unknown>, userinfo: Record<string, unknown>, signer = privateKey, nonceOverride: string | null;
  let signingAlg: "RS256" | "ES384" | "HS256", announcedAlgs: string[];
  let accounts: Account[], audits: string[], sessions: number;
  let requests: Array<Record<string, unknown>>, requestsFail: boolean;

  before(async () => {
    provider = createServer(async (req, res) => {
      const url = new URL(req.url!, issuer);
      const send = (body: unknown, status = 200) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (url.pathname === "/.well-known/openid-configuration") {
        return send({
          issuer, authorization_endpoint: `${issuer}/auth`, token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`, userinfo_endpoint: `${issuer}/userinfo`,
          response_types_supported: ["code"], id_token_signing_alg_values_supported: announcedAlgs,
        });
      }
      if (url.pathname === "/jwks") {
        return send({ keys: [
          { ...publicKey.export({ format: "jwk" }), kid: "RS256", use: "sig", alg: "RS256" },
          { ...ec.publicKey.export({ format: "jwk" }), kid: "ES384", use: "sig", alg: "ES384" },
        ] });
      }
      if (url.pathname === "/userinfo") return send({ sub: claims.sub, ...userinfo });
      let body = "";
      for await (const chunk of req) body += chunk;
      const form = new URLSearchParams(body);
      const issued = codes.get(form.get("code") ?? "");
      codes.delete(form.get("code") ?? "");
      const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      if (!issued || challenge !== issued.challenge) return send({ error: "invalid_grant" }, 400);
      return send({
        access_token: "access", token_type: "Bearer",
        id_token: jwt.sign({ nonce: nonceOverride ?? issued.nonce, ...claims },
          { RS256: signer, ES384: ec.privateKey, HS256: "fixture" }[signingAlg], {
            algorithm: signingAlg, keyid: signingAlg, issuer, audience: "client", expiresIn: "5m",
          }),
      });
    });
    issuer = await listen(provider);
    app = createServer(express().use(express.json(), cookieParser()).use("/api/auth", authRoutes));
    base = await listen(app);

    const user = prisma.user as unknown as Record<string, unknown>;
    user.findUnique = async ({ where }: { where: Record<string, unknown> }) => {
      const pair = where.ssoIssuer_ssoSubject as { ssoIssuer: string; ssoSubject: string } | undefined;
      return accounts.find((row) => pair
        ? row.ssoIssuer === pair.ssoIssuer && row.ssoSubject === pair.ssoSubject
        : row.id === where.id) ?? null;
    };
    user.findMany = async ({ where }: { where: { OR: Array<Record<string, { equals?: string; in?: string[] } | string>> } }) =>
      accounts.filter((row) => where.OR.some((match) => Object.entries(match).every(([field, rule]) =>
        typeof rule === "string" ? row[field] === rule
          : rule.in ? rule.in.includes(row[field] as string)
            : String(row[field]).toLowerCase() === rule.equals)));
    user.updateMany = async ({ where, data }: { where: Partial<Account>; data: Partial<Account> }) => {
      const row = accounts.find((candidate) => Object.entries(where).every(([field, value]) => candidate[field] === value));
      if (row && data.email && accounts.some((other) => other !== row && other.email === data.email)) {
        throw Object.assign(new Error("duplicate"), { code: "P2002" });
      }
      if (row) Object.assign(row, data);
      return { count: row ? 1 : 0 };
    };
    const tokens = prisma.refreshToken as unknown as Record<string, unknown>;
    tokens.deleteMany = async () => ({ count: 0 });
    tokens.create = async () => { sessions += 1; return {}; };
    type RequestQuery = { where: Record<string, Record<string, string>>; create: Record<string, unknown>; update: Record<string, unknown> };
    const findRequest = ({ where }: Pick<RequestQuery, "where">) =>
      requests.find((row) => row.ssoSubject === (where.ssoIssuer_ssoSubject ?? where).ssoSubject);
    Object.assign(prisma.accessRequest as unknown as Record<string, unknown>, {
      findUnique: async (query: RequestQuery) => {
        if (requestsFail) throw new Error("database detail");
        return findRequest(query) ?? null;
      },
      upsert: async (query: RequestQuery) => {
        const row = findRequest(query);
        if (row) return Object.assign(row, query.update);
        requests.push({ id: `request-${requests.length + 1}`, status: "PENDING", ...query.create });
        return requests.at(-1);
      },
      deleteMany: async (query: RequestQuery) => {
        const row = findRequest(query);
        if (row?.status !== "PENDING") return { count: 0 };
        requests.splice(requests.indexOf(row), 1);
        return { count: 1 };
      },
    });
    (prisma.auditLog as unknown as Record<string, unknown>).create =
      async ({ data }: { data: { action: string; description: string } }) => {
        audits.push(`${data.action} ${data.description}`);
        return {};
      };
  });

  after(() => {
    Object.assign(prisma.user, {
      findUnique: originals.findUnique, findMany: originals.findMany, updateMany: originals.updateMany,
    });
    Object.assign(prisma.refreshToken, { deleteMany: originals.tokenDelete, create: originals.tokenCreate });
    Object.assign(prisma.auditLog, { create: originals.audit });
    Object.assign(prisma.accessRequest, originals.request);
    for (const [name, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    for (const server of [provider, app]) { server.closeAllConnections(); server.close(); }
  });

  beforeEach(() => {
    Object.assign(process.env, {
      AUTH_LOGIN_MODE: "both", CLIENT_ORIGIN: base, NODE_ENV: "test", OIDC_ISSUER_URL: issuer,
      OIDC_CLIENT_ID: "client", OIDC_CLIENT_SECRET: "fixture",
      JWT_ACCESS_SECRET: randomBytes(32).toString("hex"), JWT_REFRESH_SECRET: randomBytes(32).toString("hex"),
    });
    for (const name of ["OIDC_TRUST_EMAIL", "OIDC_STUDENT_ID_CLAIM", "OIDC_EMPLOYEE_ID_CLAIM", "OIDC_ALLOWED_EMAIL_DOMAINS"]) {
      delete process.env[name];
    }
    resetSsoClientCache();
    accounts = [account("student")];
    claims = { sub: "subject", email: "Student@kkumail.example", email_verified: true };
    userinfo = {};
    signer = privateKey;
    signingAlg = "RS256";
    announcedAlgs = ["RS256"];
    nonceOverride = null;
    audits = [];
    sessions = 0;
    requests = [];
    requestsFail = false;
  });

  const cookieOf = (response: Response, name: string) =>
    response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${name}=`));
  const statusOf = (response: Response) => new URL(response.headers.get("location")!).searchParams.get("sso");

  const start = async () => {
    const response = await fetch(`${base}/api/auth/sso/start`, { redirect: "manual" });
    assert.equal(response.status, 302);
    const url = new URL(response.headers.get("location")!);
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    const cookie = cookieOf(response, "ssoTransaction")!;
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    const code = randomBytes(8).toString("hex");
    codes.set(code, { nonce: url.searchParams.get("nonce")!, challenge: url.searchParams.get("code_challenge")! });
    return { code, state: url.searchParams.get("state")!, cookie: cookie.split(";")[0] };
  };
  const callback = (query: Record<string, string>, cookie = "") => fetch(
    `${base}/api/auth/sso/callback?${new URLSearchParams(query)}`, { redirect: "manual", headers: { cookie } },
  );
  const signIn = async () => {
    const { code, state, cookie } = await start();
    return callback({ code, state }, cookie);
  };
  const assertRefused = (response: Response, reason: string, status = "failed", created = false) => {
    assert.equal(statusOf(response), status);
    assert.equal(cookieOf(response, "accessToken"), undefined);
    assert.equal(sessions, 0);
    assert.deepEqual(audits, [
      `auth.login.failed outcome=failed method=sso reason=${reason}`,
      ...(created ? ["auth.access-request.create outcome=PENDING"] : []),
    ]);
  };

  it("SSO-01 links one verified account and starts a session", async () => {
    const response = await signIn();
    const location = new URL(response.headers.get("location")!);
    assert.equal(`${location.origin}${location.pathname}`, `${base}/`);
    assert.equal(statusOf(response), "done");
    assert.match(cookieOf(response, "ssoTransaction")!, /Expires=Thu, 01 Jan 1970/);
    assert.equal(accounts[0].ssoSubject, "subject");
    const access = cookieOf(response, "accessToken")!.split(";")[0];
    const me = await fetch(`${base}/api/auth/me`, { headers: { cookie: access } });
    assert.equal((await me.json() as { user: { id: string } }).user.id, accounts[0].id);
    assert.ok(!audits.join().includes("kkumail") && !audits.join().includes("subject"));
  });

  it("SSO-02 a linked subject signs in even after the provider email changes", async () => {
    Object.assign(accounts[0], { ssoIssuer: issuer, ssoSubject: "subject" });
    claims = { sub: "subject", email: "new@kkumail.example", email_verified: true };
    assert.equal(statusOf(await signIn()), "done");
  });

  it("SSO-03 refuses a wrong or missing state", async () => {
    const { code, cookie } = await start();
    assertRefused(await callback({ code, state: "wrong" }, cookie), "state_invalid");
    audits = [];
    const second = await start();
    assertRefused(await callback({ code: second.code, state: second.state }), "state_invalid");
  });

  it("SSO-04 refuses a wrong nonce and a token signed by another key", async () => {
    nonceOverride = "other";
    assertRefused(await signIn(), "token_invalid");
    audits = [];
    nonceOverride = null;
    signer = otherKey;
    assertRefused(await signIn(), "token_invalid");
  });

  it("SSO-05 a code cannot be replayed", async () => {
    const { code, state, cookie } = await start();
    assert.equal(statusOf(await callback({ code, state }, cookie)), "done");
    audits = [];
    sessions = 0;
    assertRefused(await callback({ code, state }, cookie), "token_invalid");
  });

  it("SSO-06 uses an unverified email only when the operator trusts it", async () => {
    claims.email_verified = false;
    assertRefused(await signIn(), "not_found");
    process.env.OIDC_TRUST_EMAIL = "true";
    assert.equal(statusOf(await signIn()), "done");
  });

  it("SSO-07 refuses unknown, inactive, ambiguous and already linked accounts", async () => {
    process.env.OIDC_EMPLOYEE_ID_CLAIM = "employee";
    for (const [rows, reason] of [
      [[account("student", { isActive: false })], "inactive"],
      [[account("student", { isActive: false, ssoIssuer: issuer, ssoSubject: "subject" })], "inactive"],
      [[account("student"), account("staff", { employeeId: "E1" })], "ambiguous"],
      [[account("student", { ssoIssuer: issuer, ssoSubject: "someone-else" })], "subject_conflict"],
    ] as Array<[Account[], string]>) {
      accounts = rows;
      audits = [];
      claims.employee = "E1";
      assertRefused(await signIn(), reason);
    }
  });

  it("SSO-18 turns an unknown verified person into one pending request without signing them in", async () => {
    accounts = [];
    claims.name = "  Synthetic Person  ";
    assertRefused(await signIn(), "not_found", "requested", true);
    assert.equal(requests.length, 1);
    assert.deepEqual([requests[0].name, requests[0].email, requests[0].studentId], ["Synthetic Person", "student@kkumail.example", null]);

    audits = [];
    assertRefused(await signIn(), "not_found", "requested");
    assert.equal(requests.length, 1);

    audits = [];
    requests[0].status = "REJECTED";
    assertRefused(await signIn(), "not_found", "declined");

    // อนุมัติแล้วแต่บัญชีถูกลบภายหลัง ต้องรออนุมัติใหม่
    audits = [];
    requests[0].status = "APPROVED";
    assertRefused(await signIn(), "not_found", "requested", true);
    assert.equal(requests[0].status, "PENDING");

    accounts = [account("student")];
    assert.equal(statusOf(await signIn()), "done");
    assert.deepEqual(requests, []);
  });

  it("SSO-19 keeps the plain refusal when the request has no verified identity or cannot be saved", async () => {
    accounts = [];
    claims.email_verified = false;
    assertRefused(await signIn(), "not_found");
    assert.deepEqual(requests, []);
    audits = [];
    claims.email_verified = true;
    requestsFail = true;
    assertRefused(await signIn(), "not_found");
  });

  it("SSO-08 matches a student ID claim from userinfo in either format", async () => {
    process.env.OIDC_STUDENT_ID_CLAIM = "student_id";
    claims = { sub: "subject" };
    userinfo = { student_id: "6633806966" };
    accounts = [account("student", { studentId: "663380696-6" })];
    assert.equal(statusOf(await signIn()), "done");
  });

  it("SSO-09 refuses an email outside the allowed domains", async () => {
    process.env.OIDC_ALLOWED_EMAIL_DOMAINS = "kku.example";
    assertRefused(await signIn(), "domain_not_allowed");
    process.env.OIDC_ALLOWED_EMAIL_DOMAINS = "kku.example, kkumail.example";
    assert.equal(statusOf(await signIn()), "done");
  });

  it("SSO-10 reports cancellation and an unreachable provider separately", async () => {
    const { state, cookie } = await start();
    assertRefused(await callback({ error: "access_denied", state }, cookie), "cancelled", "cancelled");
    audits = [];
    resetSsoClientCache();
    process.env.OIDC_ISSUER_URL = "http://127.0.0.1:1";
    assertRefused(await fetch(`${base}/api/auth/sso/start`, { redirect: "manual" }), "provider_unavailable", "unavailable");
  });

  it("SSO-11 each login mode exposes only its own methods", async () => {
    const post = (path: string, cookie = "") => fetch(`${base}/api/auth/${path}`, {
      method: "POST", headers: { "content-type": "application/json", cookie }, body: "{}",
    });
    for (const [mode, password, sso] of [["password", true, false], ["both", true, true], ["sso", false, true]] as const) {
      process.env.AUTH_LOGIN_MODE = mode;
      assert.deepEqual(await (await fetch(`${base}/api/auth/login-options`)).json(), { password, sso });
      assert.equal((await post("login")).status, password ? 401 : 403);
      assert.equal((await fetch(`${base}/api/auth/sso/start`, { redirect: "manual" })).status, sso ? 302 : 404);
    }
    const token = (sso: boolean) => `accessToken=${jwt.sign(
      { userId: "student", role: "STUDENT", credentialVersion: 0, ...(sso ? { sso } : {}) }, process.env.JWT_ACCESS_SECRET!,
    )}`;
    const me = (cookie: string) => fetch(`${base}/api/auth/me`, { headers: { cookie } });
    assert.equal((await me(token(false))).status, 401);
    assert.equal((await me(token(true))).status, 200);
    process.env.AUTH_LOGIN_MODE = "both";
    assert.equal((await me(token(false))).status, 200, "เปิดรหัสผ่านอีกครั้งแล้วเซสชันเดิมใช้ต่อได้");
    process.env.AUTH_LOGIN_MODE = "sso";
    process.env.AUTH_LOGIN_MODE_FORCE = "password";
    try {
      assert.deepEqual(await (await fetch(`${base}/api/auth/login-options`)).json(), { password: true, sso: false }, "ทางเข้าสำรองของเซิร์ฟเวอร์");
    } finally {
      delete process.env.AUTH_LOGIN_MODE_FORCE;
    }
  });

  it("SSO-12 startup reports setting names only and ignores SSO in password mode", () => {
    delete process.env.AUTH_LOGIN_MODE;
    delete process.env.OIDC_CLIENT_SECRET;
    assert.equal(getLoginMode(), "password");
    assert.doesNotThrow(assertSsoReadyForEnvironment);
    process.env.AUTH_LOGIN_MODE = "sso";
    assert.throws(assertSsoReadyForEnvironment, /^Error: SSO requires: OIDC_CLIENT_SECRET$/);
    process.env.OIDC_CLIENT_SECRET = "fixture";
    process.env.NODE_ENV = "production";
    assert.throws(assertSsoReadyForEnvironment, /OIDC_ISSUER_URL must use HTTPS/);
    process.env.OIDC_ISSUER_URL = "https://sso.example";
    assert.throws(assertSsoReadyForEnvironment, /CLIENT_ORIGIN must use HTTPS/);
    process.env.CLIENT_ORIGIN = "https://nucare.example";
    assert.doesNotThrow(assertSsoReadyForEnvironment);
    process.env.AUTH_LOGIN_MODE = "typo";
    assert.throws(assertSsoReadyForEnvironment, /AUTH_LOGIN_MODE must be/);
  });

  it("SSO-13 signs in with the KKU settings: ES384 token and kku_cn for people without a roster email", async () => {
    signingAlg = "ES384";
    announcedAlgs = ["ES384"];
    process.env.OIDC_STUDENT_ID_CLAIM = "kku_cn";
    process.env.OIDC_EMPLOYEE_ID_CLAIM = "kku_cn";
    for (const [row, code] of [
      [account("student", { email: null, studentId: "663380696-6" }), "6633806966"],
      [account("staff", { email: null, employeeId: "E1", role: "ADVISOR" }), "E1"],
    ] as const) {
      accounts = [row];
      claims = { sub: `profile-${row.id}`, email: `${row.id}@kku.example`, email_verified: true };
      userinfo = { kku_cn: code };
      assert.equal(statusOf(await signIn()), "done");
      assert.equal(row.ssoSubject, claims.sub);
    }
  });

  it("SSO-15 saves the verified KKU email for people imported without one and never replaces an existing email", async () => {
    process.env.OIDC_STUDENT_ID_CLAIM = "kku_cn";
    userinfo = { kku_cn: "6633806966" };
    const linked = { ssoIssuer: issuer, ssoSubject: "subject" };
    for (const [row, verified, email] of [
      [account("new", { email: null, studentId: "663380696-6" }), true, "student@kkumail.example"],
      [account("linked", { email: null, studentId: "663380696-6", ...linked }), true, "student@kkumail.example"],
      [account("own", { email: "own@example.test", studentId: "663380696-6" }), true, "own@example.test"],
      [account("unverified", { email: null, studentId: "663380696-6" }), false, null],
    ] as const) {
      accounts = [row];
      claims.email_verified = verified;
      assert.equal(statusOf(await signIn()), "done", row.id as string);
      assert.equal(row.email, email, row.id as string);
    }
    assert.ok(!audits.join().includes("kkumail"));
  });

  it("SSO-16 lets one person use a student and a staff account that share a KKU email", async () => {
    process.env.OIDC_STUDENT_ID_CLAIM = "kku_cn";
    process.env.OIDC_EMPLOYEE_ID_CLAIM = "kku_cn";
    const student = account("student", { email: null, studentId: "663380696-6" });
    const staff = account("staff", { email: null, employeeId: "E1", role: "ADVISOR" });
    accounts = [student, staff];
    for (const [row, code] of [[student, "6633806966"], [staff, "E1"], [staff, "E1"]] as const) {
      claims = { sub: `profile-${row.id}`, email: "same@kku.example", email_verified: true };
      userinfo = { kku_cn: code };
      assert.equal(statusOf(await signIn()), "done", row.id as string);
      assert.equal(row.ssoSubject, claims.sub);
    }
    assert.deepEqual([student.email, staff.email], ["same@kku.example", null]);
  });

  it("SSO-17 still refuses a student ID that is linked to another KKU profile", async () => {
    process.env.OIDC_STUDENT_ID_CLAIM = "kku_cn";
    userinfo = { kku_cn: "6633806966" };
    accounts = [
      account("owner", { email: null, studentId: "663380696-6", ssoIssuer: issuer, ssoSubject: "someone-else" }),
      account("student"),
    ];
    assertRefused(await signIn(), "ambiguous");
  });

  it("SSO-14 refuses a signature type the provider does not announce, and shared-secret signatures always", async () => {
    announcedAlgs = ["ES384"];
    assertRefused(await signIn(), "token_invalid");
    audits = [];
    resetSsoClientCache();
    announcedAlgs = ["none", "HS256"];
    signingAlg = "HS256";
    assertRefused(await signIn(), "token_invalid");
  });
});
