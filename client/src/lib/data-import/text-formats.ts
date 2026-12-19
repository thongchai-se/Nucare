/** ชนิดไฟล์ที่ดูจากเนื้อไฟล์ (ไม่เชื่อนามสกุล) */
export type SniffedKind = "zip" | "ole" | "markup" | "text";

/**
 * ดู magic bytes ต้นไฟล์
 * — zip: .xlsx .xlsm .xltx .ods
 * — ole: Excel 97–2003 (.xls แบบไบนารี) และ .xlsb บางรุ่น
 * — markup: HTML หรือ XML ที่ระบบลงทะเบียนมักส่งออกโดยตั้งชื่อเป็น .xls
 */
export const sniffFileKind = (bytes: Uint8Array): SniffedKind => {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return "zip";
  if (
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  )
    return "ole";
  const head = decodeText(bytes.subarray(0, 2048))
    .replace(/^﻿/, "")
    .trimStart()
    .toLowerCase();
  if (head.startsWith("<")) return "markup";
  return "text";
};

/**
 * แปลง bytes เป็นข้อความ: เคารพ BOM (UTF-8/UTF-16) ถ้าไม่ใช่ UTF-8 ที่ถูกต้อง
 * ให้ถือเป็น windows-874 (TIS-620) ซึ่ง Excel ภาษาไทยบน Windows ใช้บันทึก CSV
 */
export const decodeText = (bytes: Uint8Array): string => {
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-874").decode(bytes);
  }
};

const DELIMITERS = [",", "\t", ";", "|"] as const;

/** เลือกตัวคั่นที่ทำให้ 5 บรรทัดแรกมีจำนวนคอลัมน์มากและสม่ำเสมอที่สุด (ไม่นับในเครื่องหมายคำพูด) */
export const detectDelimiter = (text: string): string => {
  const lines = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .slice(0, 5);
  let best: string = ",";
  let bestScore = 0;
  for (const delimiter of DELIMITERS) {
    const counts = lines.map((line) => {
      let count = 0;
      let quoted = false;
      for (const char of line) {
        if (char === '"') quoted = !quoted;
        else if (char === delimiter && !quoted) count += 1;
      }
      return count;
    });
    const min = counts.length ? Math.min(...counts) : 0;
    if (min > bestScore) {
      best = delimiter;
      bestScore = min;
    }
  }
  return best;
};
