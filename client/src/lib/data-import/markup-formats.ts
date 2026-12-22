import type { RawCell, RawSheet } from "./parse-roster";

/* ตัวอ่านไฟล์ที่ต้องใช้ DOMParser ของเบราว์เซอร์ (HTML, SpreadsheetML 2003, ODS) */

const MAX_COLUMNS = 200;
const MAX_ROWS = 20_000;

const cleanText = (value: string | null | undefined) =>
  (value ?? "").replace(/ /g, " ").trim();

const trimTrailingBlank = (rows: RawCell[][]): RawCell[][] => {
  const result = rows.map((row) => {
    let end = row.length;
    while (end > 0 && (row[end - 1] === "" || row[end - 1] == null)) end -= 1;
    return row.slice(0, end);
  });
  let last = result.length;
  while (last > 0 && result[last - 1].length === 0) last -= 1;
  return result.slice(0, last);
};

/** ตาราง HTML (ระบบลงทะเบียนหลายแห่งส่งออกเป็น .xls ที่ข้างในเป็น HTML) — ตารางละ 1 ชีต */
const readHtmlTables = (doc: Document): RawSheet[] =>
  Array.from(doc.querySelectorAll("table"))
    .map((table, index) => {
      const rows: RawCell[][] = [];
      for (const tr of Array.from(table.rows).slice(0, MAX_ROWS)) {
        const row: RawCell[] = [];
        for (const cell of Array.from(tr.cells)) {
          row.push(cleanText(cell.textContent));
          const span = Math.min(Math.max(cell.colSpan, 1), MAX_COLUMNS);
          for (let extra = 1; extra < span; extra += 1) row.push("");
        }
        rows.push(row.slice(0, MAX_COLUMNS));
      }
      return { name: `ตาราง ${index + 1}`, rows: trimTrailingBlank(rows) };
    })
    .filter((sheet) => sheet.rows.length > 0);

const SS_NS = "urn:schemas-microsoft-com:office:spreadsheet";

/** XML Spreadsheet 2003 (Excel "บันทึกเป็น XML") */
const readSpreadsheetMl = (doc: Document): RawSheet[] =>
  Array.from(doc.getElementsByTagNameNS(SS_NS, "Worksheet")).map(
    (worksheet, index) => {
      const rows: RawCell[][] = [];
      for (const rowEl of Array.from(
        worksheet.getElementsByTagNameNS(SS_NS, "Row"),
      ).slice(0, MAX_ROWS)) {
        const rowIndex =
          Number(rowEl.getAttributeNS(SS_NS, "Index")) || rows.length + 1;
        while (rows.length < rowIndex - 1) rows.push([]);
        const row: RawCell[] = [];
        for (const cellEl of Array.from(
          rowEl.getElementsByTagNameNS(SS_NS, "Cell"),
        )) {
          const cellIndex =
            Number(cellEl.getAttributeNS(SS_NS, "Index")) || row.length + 1;
          if (cellIndex > MAX_COLUMNS) break;
          while (row.length < cellIndex - 1) row.push("");
          const data = cellEl.getElementsByTagNameNS(SS_NS, "Data")[0];
          const text = cleanText(data?.textContent);
          row.push(
            data?.getAttributeNS(SS_NS, "Type") === "Number" && text !== ""
              ? Number(text)
              : text,
          );
        }
        rows.push(row);
      }
      return {
        name: worksheet.getAttributeNS(SS_NS, "Name") || `ชีต ${index + 1}`,
        rows: trimTrailingBlank(rows),
      };
    },
  );

/** อ่าน HTML หรือ XML ที่ตั้งชื่อเป็น .xls/.xml */
export const readMarkupSheets = (text: string): RawSheet[] => {
  const isSpreadsheetMl =
    /urn:schemas-microsoft-com:office:spreadsheet/.test(text) &&
    /<\s*(ss:)?Workbook/i.test(text);
  if (isSpreadsheetMl) {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (!doc.querySelector("parsererror")) return readSpreadsheetMl(doc);
  }
  return readHtmlTables(new DOMParser().parseFromString(text, "text/html"));
};

const TABLE_NS = "urn:oasis:names:tc:opendocument:xmlns:table:1.0";
const OFFICE_NS = "urn:oasis:names:tc:opendocument:xmlns:office:1.0";
const TEXT_NS = "urn:oasis:names:tc:opendocument:xmlns:text:1.0";

/** OpenDocument Spreadsheet (.ods จาก LibreOffice / Google Sheets) */
export const readOdsSheets = async (bytes: Uint8Array): Promise<RawSheet[]> => {
  const { unzipSync, strFromU8 } = await import("fflate");
  const files = unzipSync(bytes, {
    filter: (file) => file.name === "content.xml",
  });
  const content = files["content.xml"];
  if (!content) throw new Error("ไม่พบข้อมูลตารางในไฟล์ .ods");
  const doc = new DOMParser().parseFromString(
    strFromU8(content),
    "application/xml",
  );

  return Array.from(doc.getElementsByTagNameNS(TABLE_NS, "table")).map(
    (table, index) => {
      const rows: RawCell[][] = [];
      for (const rowEl of Array.from(
        table.getElementsByTagNameNS(TABLE_NS, "table-row"),
      )) {
        const row: RawCell[] = [];
        for (const cellEl of Array.from(rowEl.children)) {
          if (
            cellEl.localName !== "table-cell" &&
            cellEl.localName !== "covered-table-cell"
          )
            continue;
          const paragraphs = Array.from(
            cellEl.getElementsByTagNameNS(TEXT_NS, "p"),
          ).map((p) => p.textContent ?? "");
          const text = cleanText(paragraphs.join(" "));
          const type = cellEl.getAttributeNS(OFFICE_NS, "value-type");
          const rawValue = cellEl.getAttributeNS(OFFICE_NS, "value");
          const value: RawCell =
            (type === "float" || type === "percentage") && rawValue
              ? Number(rawValue)
              : text;
          const repeat =
            Number(
              cellEl.getAttributeNS(TABLE_NS, "number-columns-repeated"),
            ) || 1;
          for (
            let count = 0;
            count < repeat && row.length < MAX_COLUMNS;
            count += 1
          )
            row.push(value);
        }
        const repeatRows =
          Number(rowEl.getAttributeNS(TABLE_NS, "number-rows-repeated")) || 1;
        const isBlank = row.every((cell) => cell === "");
        for (
          let count = 0;
          count < (isBlank ? 1 : repeatRows) && rows.length < MAX_ROWS;
          count += 1
        )
          rows.push(row);
      }
      return {
        name: table.getAttributeNS(TABLE_NS, "name") || `ชีต ${index + 1}`,
        rows: trimTrailingBlank(rows),
      };
    },
  );
};
