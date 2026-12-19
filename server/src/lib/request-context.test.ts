import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import { appendRequestIdToAuditDescription } from "./audit-log";
import { humanizeAuditMetadata } from "./audit-display";
import { getCurrentRequestId, isValidRequestId, resolveRequestId } from "./request-context";
import { REQUEST_ID_HEADER, requestIdMiddleware } from "../middleware/request-id.middleware";

describe("request-id context & middleware", () => {
  it("accepts valid UUID / compact 32-hex IDs and rejects invalid or injected headers", () => {
    const validUuid = "a1b2c3d4-e5f6-4789-abcd-0123456789ef";
    const compactUuid = "a1b2c3d4e5f64789abcd0123456789ef";

    assert.equal(isValidRequestId(validUuid), true);
    assert.equal(isValidRequestId(compactUuid), true);
    assert.equal(resolveRequestId(`  ${validUuid}  `), validUuid);

    assert.equal(isValidRequestId("not-a-uuid"), false);
    assert.equal(isValidRequestId(`${validUuid}\r\nX-Injected: 1`), false);
    assert.equal(isValidRequestId(""), false);

    const generated = resolveRequestId("malicious/../../header");
    assert.equal(isValidRequestId(generated), true);
    assert.notEqual(generated, "malicious/../../header");
  });

  it("echoes valid X-Request-Id header and propagates requestId through AsyncLocalStorage", () => {
    const incoming = "9f8e7d6c-5b4a-4321-8765-abcdef012345";
    const headers = new Map<string, string>();
    const req = {
      get: (name: string) => (name.toLowerCase() === "x-request-id" ? incoming : undefined),
    } as unknown as Request;
    const res = {
      setHeader: (name: string, value: string) => {
        headers.set(name, value);
      },
    } as unknown as Response;

    let observedInContext: string | undefined;
    requestIdMiddleware(req, res, () => {
      observedInContext = getCurrentRequestId();
    });

    assert.equal(req.requestId, incoming);
    assert.equal(headers.get(REQUEST_ID_HEADER), incoming);
    assert.equal(observedInContext, incoming);
    assert.equal(getCurrentRequestId(), undefined);
  });

  it("generates a new UUID when incoming X-Request-Id is missing or invalid", () => {
    const headers = new Map<string, string>();
    const req = {
      get: () => "invalid-id!",
    } as unknown as Request;
    const res = {
      setHeader: (name: string, value: string) => {
        headers.set(name, value);
      },
    } as unknown as Response;

    requestIdMiddleware(req, res, () => undefined);

    assert.ok(req.requestId);
    assert.equal(isValidRequestId(req.requestId), true);
    assert.equal(headers.get(REQUEST_ID_HEADER), req.requestId);
  });

  it("appends reqId to audit descriptions without breaking Thai humanizeAuditMetadata", () => {
    const id = "12345678-1234-4123-8123-1234567890ab";

    const kv = appendRequestIdToAuditDescription("op=open notifiedCount=5", id);
    assert.equal(kv, `op=open notifiedCount=5 reqId=${id}`);
    const humanizedKv = humanizeAuditMetadata(kv);
    assert.ok(humanizedKv?.includes("รหัสคำขอ"));
    assert.ok(humanizedKv?.includes(id));

    const prose = appendRequestIdToAuditDescription("เปิดโหมดปิดปรับปรุงระบบ", id);
    assert.equal(prose, `เปิดโหมดปิดปรับปรุงระบบ [req:${id}]`);
    assert.equal(humanizeAuditMetadata(prose), prose);
  });
});
