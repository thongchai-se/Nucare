import { parseCsvText, type RawSheet } from "./parse-roster";
import { decodeText, detectDelimiter, sniffFileKind } from "./text-formats";

export const IMPORT_MAX_FILE_BYTES = 5 * 1024 * 1024;

/** นามสกุลที่ให้เลือกในหน้าต่างเลือกไฟล์ (ตัวอ่านจริงดูจากเนื้อไฟล์) */
export const IMPORT_ACCEPT =
  ".xlsx,.xlsm,.xltx,.xls,.ods,.csv,.tsv,.txt,.xml,.htm,.html,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.oasis.opendocument.spreadsheet,text/csv,text/tab-separated-values,text/plain";

export class ImportFileError extends Error {}

/** Excel 97–2003 (.xls ไบนารี) และ .xlsb — ใช้ SheetJS (โหลดเฉพาะเมื่อเจอไฟล์ชนิดนี้) */
const readLegacyWorkbook = async (bytes: Uint8Array): Promise<RawSheet[]> => {
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(bytes, {
    type: "array",
    cellDates: true,
    dense: true,
  });
  return workbook.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json<RawSheet["rows"][number]>(
      workbook.Sheets[name],
      {
        header: 1,
        raw: true,
        defval: "",
        blankrows: true,
      },
    ),
  }));
};

/** อ่านไฟล์ตารางทุกแบบที่รองรับในเบราว์เซอร์ คืนข้อมูลดิบรายชีต (ไลบรารีโหลดเมื่อใช้งานเท่านั้น) */
export const readSpreadsheetFile = async (file: File): Promise<RawSheet[]> => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length === 0) throw new ImportFileError("ไฟล์ว่างเปล่า");
  const kind = sniffFileKind(bytes);
  let sheets: RawSheet[];

  if (kind === "ole") {
    try {
      sheets = await readLegacyWorkbook(bytes);
    } catch {
      throw new ImportFileError(
        "อ่านไฟล์ Excel รุ่นเก่าไม่ได้ ไฟล์อาจตั้งรหัสผ่านไว้ ลองบันทึกเป็น .xlsx แล้วอัปโหลดใหม่",
      );
    }
  } else if (kind === "zip") {
    const { unzipSync } = await import("fflate");
    const names: string[] = [];
    unzipSync(bytes, {
      filter: (entry) => {
        names.push(entry.name);
        return false;
      },
    });
    if (
      names.includes("content.xml") ||
      file.name.toLowerCase().endsWith(".ods")
    ) {
      const { readOdsSheets } = await import("./markup-formats");
      sheets = await readOdsSheets(bytes);
    } else {
      const { default: readXlsxFile } = await import("read-excel-file/browser");
      const workbook = await readXlsxFile(file);
      sheets = workbook.map((sheet) => ({
        name: sheet.sheet,
        rows: sheet.data,
      }));
    }
  } else if (kind === "markup") {
    const { readMarkupSheets } = await import("./markup-formats");
    sheets = readMarkupSheets(decodeText(bytes));
  } else {
    const text = decodeText(bytes);
    sheets = [
      { name: file.name, rows: parseCsvText(text, detectDelimiter(text)) },
    ];
  }

  if (sheets.length === 0) throw new ImportFileError("ไม่พบตารางข้อมูลในไฟล์");
  return sheets;
};
