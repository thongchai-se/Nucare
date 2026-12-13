import type { SurveyRetainedAnswerExportRow } from "@/types/survey";
import { formatOfficialRecordCode } from "./official-ref";

/** คงข้อความที่อาจถูกโปรแกรมตารางคำนวณตีความเป็นสูตรให้อยู่ในรูปข้อความ */
export const escapeCsvCell = (value: unknown): string => {
  const text = value === null || value === undefined ? "" : String(value);
  const safeText = typeof value !== "number" && /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/u.test(text)
    ? `'${text}`
    : text;
  return `"${safeText.replace(/"/g, '""')}"`;
};

export const rowsToCsv = (rows: unknown[][]): string =>
  rows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n");

/** ส่งไฟล์ให้เบราว์เซอร์และคืนหน่วยความจำหลังเริ่มดาวน์โหลด */
export const downloadCsv = (filename: string, rows: unknown[][]): void => {
  const csv = `\uFEFF${rowsToCsv(rows)}`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const anchor = document.createElement("a");
  const url = URL.createObjectURL(blob);
  anchor.href = url;
  anchor.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  anchor.hidden = true;
  try {
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
};

export const pushCsvSection = (
  rows: unknown[][],
  sectionTitle: string,
  headers: unknown[],
  dataRows: unknown[][]
): void => {
  if (rows.length > 0) {
    rows.push([]);
  }

  rows.push([sectionTitle]);
  rows.push(headers);
  rows.push(...dataRows);
};

export const pushKeyValueRows = (rows: unknown[][], entries: Array<[string, unknown]>): void => {
  for (const [label, value] of entries) {
    rows.push([label, value]);
  }
};
/** เพิ่มคำตอบที่บันทึกไว้โดยใช้รหัสเชื่อมกับผลส่ง และคงข้อความหลายบรรทัด */
export function pushRetainedAnswerRows(rows: unknown[][], answers: readonly SurveyRetainedAnswerExportRow[]): void {
  pushCsvSection(rows, "คำตอบที่บันทึกไว้", ["responseRef", "questionRef", "order", "question", "answer"],
    answers.map(({ responseId, questionId, order, prompt, value }) => [
      formatOfficialRecordCode({ id: responseId, entityType: "SurveyResponse" }),
      formatOfficialRecordCode({ id: questionId, entityType: "SurveyQuestion" }),
      order, prompt, Array.isArray(value) ? value.join("\n") : value,
    ]),
  );
}
