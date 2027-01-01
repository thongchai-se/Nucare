import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { computeToastElapsedProgress, consultationStatusToastMessage, formatToastCountdownSeconds, resolveToastContent, toastDurationMs } from "./expandable-toast";

describe("toast", () => {
  it("ET-01 นับวินาทีปัดขึ้นและกันค่าติดลบ", () => {
    assert.deepEqual([14_200, 1000, 1, 0, -5].map(formatToastCountdownSeconds), [15, 1, 1, 0, 0]);
  });

  it("ET-02 แถบเวลาเดินตามสัดส่วนที่ผ่านไป", () => {
    assert.equal(computeToastElapsedProgress(15_000, 15_000), 0);
    assert.equal(computeToastElapsedProgress(7500, 15_000), 0.5);
    assert.equal(computeToastElapsedProgress(0, 15_000), 1);
    assert.equal(computeToastElapsedProgress(100, 0), 1);
  });

  it("ET-03 ผลสำเร็จสั้น ๆ หายเร็ว ปัญหาและข้อความที่มีรายละเอียดอยู่นานกว่า", () => {
    assert.ok(toastDurationMs("success", false) < toastDurationMs("success", true));
    assert.ok(toastDurationMs("success", true) < toastDurationMs("error", false));
    assert.equal(toastDurationMs("warning", true), toastDurationMs("error", true));
  });

  it("ET-04 แยกผลกับสิ่งที่ต้องทำต่อที่จุดจบประโยค ไม่ตัดกลางชื่อ", () => {
    const parts = (title: string, tone: "success" | "error" = "success") => { const { title: head, description } = resolveToastContent({ title, tone }); return [head, description]; };
    assert.deepEqual(parts("เลื่อนนัดแล้ว ระบบแจ้งนักศึกษาให้แล้ว"), ["เลื่อนนัดแล้ว", "ระบบแจ้งนักศึกษาให้แล้ว"]);
    assert.deepEqual(parts("รับช่วงเคสไม่สำเร็จ กรุณาลองใหม่", "error"), ["รับช่วงเคสไม่สำเร็จ", "กรุณาลองใหม่"]);
    assert.deepEqual(parts("แชทพบข้อความใหม่ กรุณาตรวจสอบแล้วบันทึกอีกครั้ง", "error"), ["แชทพบข้อความใหม่", "กรุณาตรวจสอบแล้วบันทึกอีกครั้ง"]);
    assert.deepEqual(parts("รับเคสแล้ว — นัดได้ที่เคสที่ดูแล · วันนี้"), ["รับเคสแล้ว", "นัดได้ที่เคสที่ดูแล · วันนี้"]);
    const named = "บันทึกการติดตาม นักศึกษา ชื่อยาวมากสำหรับทดสอบ แล้ว";
    assert.deepEqual(parts(named), [named, ""]);
    assert.deepEqual(parts("ปิดเรื่องแล้ว"), ["ปิดเรื่องแล้ว", ""]);
  });

  it("ET-05 ใช้รายละเอียดที่ส่งมา และไม่แสดงซ้ำกับหัวข้อ", () => {
    assert.equal(resolveToastContent({ title: "เพิ่มบัญชีแล้ว", description: "รหัสผ่านชั่วคราว TestA1!" }).description, "รหัสผ่านชั่วคราว TestA1!");
    assert.equal(resolveToastContent({ title: "บันทึกแล้ว", description: "บันทึกแล้ว" }).description, "");
  });

  it("แปลข้อความอังกฤษจากระบบก่อนแสดง และใช้ข้อความไทยเมื่อไม่รู้จัก", () => {
    assert.equal(resolveToastContent({ title: " User updated successfully. ", tone: "success" }).title, "บันทึกข้อมูลผู้ใช้แล้ว");
    assert.equal(resolveToastContent({ title: "User not found", tone: "error" }).title, "ไม่พบบัญชีนี้");
    const failure = resolveToastContent({ title: "Mutation rejected", description: "Identifier conflict detected", tone: "error" });
    assert.deepEqual([failure.title, failure.description], ["ทำรายการไม่สำเร็จ", ""]);
    assert.equal(resolveToastContent({ title: "Request stored", description: "John Smith", tone: "success" }).description, "John Smith");
  });

  it("ข้อความตามสถานะคำขอปรึกษา", () => {
    assert.deepEqual(["ACCEPTED", "CANCELLED", "CLOSED"].map(consultationStatusToastMessage), ["รับเรื่องแล้ว", "ยกเลิกคำขอปรึกษาแล้ว", "ปิดเรื่องแล้ว"]);
  });

  it("ทุกหน้าใช้คำแบบเดียวกัน: ทำเสร็จลงท้ายว่าแล้ว และทำไม่ได้ใช้คำว่าไม่สำเร็จ", () => {
    const calls = /(?:pushToast|setToast|setNotice|showToast|showSuccess|notify)\((?:\{[^}]*?\}|[^;]*?)\)/gs;
    const wrong = readdirSync("src", { withFileTypes: true, recursive: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".tsx"))
      .flatMap((entry) => [...readFileSync(`${entry.parentPath}/${entry.name}`, "utf8").matchAll(calls)]
        .flatMap(([call]) => call.match(/"[^"]*(?:(?<!ไม่)สำเร็จ|ไม่สามารถ)[^"]*"/g) ?? []).map((text) => `${entry.name} ${text}`));
    assert.deepEqual(wrong, []);
  });
});
