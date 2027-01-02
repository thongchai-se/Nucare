import assert from "node:assert/strict";
import { describe, it } from "node:test";
import express from "express";
import { once } from "node:events";
import {
  FRIENDLY_BAD_REQUEST,
  FRIENDLY_INTERNAL_ERROR,
  FRIENDLY_PAYLOAD_TOO_LARGE,
  isPayloadTooLargeError,
  resolveFormValidationMessage,
  resolveUnhandledHttpError,
} from "./http-error-message";

describe("http-error-message", () => {
  it("ส่งคำแนะนำของฟอร์มหรือใช้ข้อความสำรองเมื่อมีเฉพาะข้อผิดพลาดทางเทคนิค", () => {
    const invalidType = { code: "invalid_type", message: "Expected number, received string" };
    const fallback = "กรุณาตรวจคะแนนที่กรอก";
    const dateIssue = { code: "custom", message: "วันและเวลาปิดรับคำตอบต้องอยู่หลังเวลาเปิด" };
    assert.equal(resolveFormValidationMessage([invalidType], fallback), fallback);
    assert.equal(resolveFormValidationMessage([invalidType, dateIssue], fallback), dateIssue.message);
  });
  it("HE-01 ตรวจ PayloadTooLarge จาก type entity.too.large", () => {
    assert.equal(isPayloadTooLargeError({ type: "entity.too.large", status: 413 }), true);
    assert.equal(isPayloadTooLargeError({ name: "PayloadTooLargeError" }), true);
    assert.equal(isPayloadTooLargeError({ message: "request entity too large" }), true);
    assert.equal(isPayloadTooLargeError({ message: "boom" }), false);
  });

  it("HE-02 แปลงเป็นข้อความไทยและสถานะที่ถูกต้อง", () => {
    assert.deepEqual(resolveUnhandledHttpError({ type: "entity.too.large" }), {
      status: 413,
      message: FRIENDLY_PAYLOAD_TOO_LARGE,
    });
    assert.deepEqual(resolveUnhandledHttpError(new Error("unexpected")), {
      status: 500,
      message: FRIENDLY_INTERNAL_ERROR,
    });
  });

  it("HE-03 คำขอผิดรูปแบบจาก Express จริงได้ 400 ไม่ใช่ 500", async (t) => {
    const app = express();
    app.use(express.json());
    app.post("/items/:id", (_req, res) => { res.json({ ok: true }); });
    app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      const { status, message } = resolveUnhandledHttpError(error);
      res.status(status).json({ message });
    });
    const server = app.listen(0, "127.0.0.1");
    t.after(() => server.close());
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const post = (path: string, body: string) => fetch(`http://127.0.0.1:${address.port}${path}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body,
    });
    for (const response of [await post("/items/1", "{bad"), await post("/items/%E0%A4%A", "{}")]) {
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { message: FRIENDLY_BAD_REQUEST });
    }
  });

  it("HE-04 error ภายในที่มี status 4xx ติดมายังเป็น 500", () => {
    assert.equal(resolveUnhandledHttpError(Object.assign(new Error("upstream"), { status: 404 })).status, 500);
    assert.equal(resolveUnhandledHttpError(Object.assign(new Error("boom"), { status: 503, expose: true })).status, 500);
  });
});
