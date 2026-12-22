import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Role } from "@prisma/client";
import type { Request, Response } from "express";
import { createAdminSystemHealthHandler } from "../controllers/site-settings.controller";
import { checkDatabaseHealth } from "./health";

describe("health checks", () => {
  it("returns ok when database ping succeeds and not-ok when it rejects or times out", async () => {
    const ok = await checkDatabaseHealth(async () => [{ "?column?": 1 }], 500);
    assert.equal(ok.ok, true);
    assert.equal(ok.timedOut, undefined);

    const failed = await checkDatabaseHealth(async () => {
      throw new Error("ECONNREFUSED");
    }, 500);
    assert.equal(failed.ok, false);

    const timedOut = await checkDatabaseHealth(
      () => new Promise(() => undefined),
      30
    );
    assert.equal(timedOut.ok, false);
    assert.equal(timedOut.timedOut, true);
  });

  it("GET /api/admin/system/health returns 200 when DB is up, 503 when DB is down, and 403 for non-admin", async () => {
    const invoke = async (handler: ReturnType<typeof createAdminSystemHealthHandler>, role: Role = Role.ADMIN) => {
      let statusCode = 0;
      let payload: Record<string, unknown> | null = null;
      const req = {
        user: { userId: "user-1", role, roles: [role] },
      } as unknown as Request;
      const res = {
        status(code: number) {
          statusCode = code;
          return this;
        },
        json(body: Record<string, unknown>) {
          payload = body;
          return this;
        },
      } as unknown as Response;

      await handler(req, res);
      return { statusCode, payload };
    };

    const healthyHandler = createAdminSystemHealthHandler(async () => [{ "?column?": 1 }]);
    const unhealthyHandler = createAdminSystemHealthHandler(async () => {
      throw new Error("database unreachable");
    });

    const healthy = await invoke(healthyHandler, Role.ADMIN);
    assert.equal(healthy.statusCode, 200);
    assert.equal(healthy.payload?.ok, true);
    assert.equal((healthy.payload?.database as { ok: boolean }).ok, true);

    const previousProvider = process.env.EMAIL_PROVIDER;
    try {
      for (const [provider, enabled] of [["smtp", true], ["http", true], ["console", false], ["disabled", false]] as const) {
        process.env.EMAIL_PROVIDER = provider;
        assert.deepEqual((await invoke(healthyHandler)).payload?.email, { enabled }, provider);
      }
    } finally {
      if (previousProvider === undefined) delete process.env.EMAIL_PROVIDER;
      else process.env.EMAIL_PROVIDER = previousProvider;
    }

    const unhealthy = await invoke(unhealthyHandler, Role.ADMIN);
    assert.equal(unhealthy.statusCode, 503);
    assert.equal(unhealthy.payload?.ok, false);
    assert.equal((unhealthy.payload?.database as { ok: boolean }).ok, false);

    const forbidden = await invoke(healthyHandler, Role.STUDENT);
    assert.equal(forbidden.statusCode, 403);
  });
});
