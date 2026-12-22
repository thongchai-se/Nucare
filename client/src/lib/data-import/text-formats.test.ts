import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCsvText } from "./parse-roster";
import { decodeText, detectDelimiter, sniffFileKind } from "./text-formats";

const utf8 = (text: string) => new TextEncoder().encode(text);

describe("sniffFileKind", () => {
  it("ดูชนิดจากเนื้อไฟล์ ไม่ใช่นามสกุล", () => {
    assert.equal(sniffFileKind(new Uint8Array([0x50, 0x4b, 3, 4])), "zip");
    assert.equal(
      sniffFileKind(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1])),
      "ole",
    );
    assert.equal(
      sniffFileKind(utf8("﻿  <html><table></table></html>")),
      "markup",
    );
    assert.equal(sniffFileKind(utf8("รหัสนักศึกษา,ชื่อ\n1,ก")), "text");
  });
});

describe("decodeText", () => {
  it("อ่าน UTF-8, UTF-16 และ windows-874 (CSV ภาษาไทยจาก Excel)", () => {
    assert.equal(decodeText(utf8("ชั้นปี")), "ชั้นปี");
    const utf16 = new Uint8Array([0xff, 0xfe, 0x01, 0x0e]);
    assert.equal(decodeText(utf16), "ก");
    // "ชั้นปี" ในรหัส TIS-620 / windows-874
    const tis = new Uint8Array([0xaa, 0xd1, 0xe9, 0xb9, 0xbb, 0xd5]);
    assert.equal(decodeText(tis), "ชั้นปี");
  });
});

describe("detectDelimiter", () => {
  it("เลือกตัวคั่นที่ใช้จริง และไม่นับในเครื่องหมายคำพูด", () => {
    assert.equal(detectDelimiter("a,b,c\n1,2,3"), ",");
    assert.equal(detectDelimiter('a\tb\tc\n1\t"x, y"\t3'), "\t");
    assert.equal(detectDelimiter('a;b;c\n1;"2,5";3'), ";");
    assert.deepEqual(parseCsvText('a;b\n1;"x;y"', ";"), [
      ["a", "b"],
      ["1", "x;y"],
    ]);
  });
});
