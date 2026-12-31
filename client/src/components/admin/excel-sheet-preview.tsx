"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { UI_BUTTON_SECONDARY } from "@/lib/ui-classes";
import {
  EXAMPLE_WORKBOOK,
  downloadImportWorkbook,
  type ExampleSheet,
} from "@/lib/data-import/examples";

const EXCEL_GREEN = "#217346";
const GRID = "#d4d4d4";
const HEADER_FILL = "#DCE8F5";
const LINK_FILL = "#FFF2CC";
const BLANK_ROWS = 4;
const ROW_HEADER_WIDTH = 40;
const MIN_GRID_WIDTH = 1100;

const columnLetter = (index: number): string => {
  let label = "";
  let value = index + 1;
  while (value > 0) {
    const remainder = (value - 1) % 26;
    label = String.fromCharCode(65 + remainder) + label;
    value = Math.floor((value - 1) / 26);
  }
  return label;
};

type CellRef = { row: number; col: number };

const cellText = (sheet: ExampleSheet, ref: CellRef): string => {
  if (sheet.notes) return ref.col === 0 ? (sheet.notes[ref.row] ?? "") : "";
  if (ref.row === 0) {
    const column = sheet.columns[ref.col];
    return column ? `${column.label}${column.required ? " *" : ""}` : "";
  }
  return sheet.rows[ref.row - 1]?.[ref.col] ?? "";
};

function SheetGrid({
  sheet,
  selected,
  onSelect,
}: {
  sheet: ExampleSheet;
  selected: CellRef;
  onSelect: (ref: CellRef) => void;
}) {
  const columnWidths = sheet.columns.map((column) => column.width);
  // เติมคอลัมน์ว่างให้เต็มกรอบเหมือนหน้าจอ Excel
  while (
    columnWidths.reduce((sum, width) => sum + width, 0) < MIN_GRID_WIDTH ||
    columnWidths.length < sheet.columns.length + 2
  ) {
    columnWidths.push(72);
  }
  const rowCount =
    (sheet.notes ? sheet.notes.length : sheet.rows.length + 1) + BLANK_ROWS;

  return (
    <table
      className="border-separate border-spacing-0 text-[13px] text-slate-900"
      style={{ tableLayout: "fixed" }}
    >
      <colgroup>
        <col style={{ width: ROW_HEADER_WIDTH }} />
        {columnWidths.map((width, index) => (
          <col key={index} style={{ width }} />
        ))}
      </colgroup>
      <thead>
        <tr>
          <th
            aria-hidden="true"
            className="sticky left-0 z-20 h-6 bg-[#f3f3f3]"
            style={{
              borderRight: `1px solid ${GRID}`,
              borderBottom: `1px solid ${GRID}`,
            }}
          />
          {columnWidths.map((_, col) => (
            <th
              key={col}
              scope="col"
              className="h-6 text-center text-xs font-normal"
              style={{
                borderRight: `1px solid ${GRID}`,
                borderBottom: `1px solid ${selected.col === col ? EXCEL_GREEN : GRID}`,
                background: selected.col === col ? "#d3f0e0" : "#f3f3f3",
                color: selected.col === col ? EXCEL_GREEN : "#444",
              }}
            >
              {columnLetter(col)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rowCount }, (_, row) => {
          const isHeader = !sheet.notes && row === 0;
          return (
            <tr key={row}>
              <th
                scope="row"
                className="sticky left-0 z-10 h-[26px] text-center text-xs font-normal"
                style={{
                  borderRight: `1px solid ${selected.row === row ? EXCEL_GREEN : GRID}`,
                  borderBottom: `1px solid ${GRID}`,
                  background: selected.row === row ? "#d3f0e0" : "#f3f3f3",
                  color: selected.row === row ? EXCEL_GREEN : "#444",
                }}
              >
                {row + 1}
              </th>
              {columnWidths.map((_, col) => {
                const column = sheet.columns[col];
                const text = cellText(sheet, { row, col });
                const isSelected = selected.row === row && selected.col === col;
                const isLink =
                  Boolean(column?.link) && !isHeader && text !== "";
                const isTitle = Boolean(sheet.notes) && row === 0;
                return (
                  <td
                    key={col}
                    onClick={() => onSelect({ row, col })}
                    className={`h-[26px] cursor-cell px-1.5 ${sheet.notes ? "overflow-visible" : "overflow-hidden text-ellipsis"} whitespace-nowrap`}
                    style={{
                      borderRight: `1px solid ${sheet.notes && col === 0 ? "transparent" : "#e2e2e2"}`,
                      borderBottom: `1px solid ${isHeader ? GRID : "#e2e2e2"}`,
                      background: isHeader
                        ? HEADER_FILL
                        : isLink
                          ? LINK_FILL
                          : sheet.notes
                            ? "transparent"
                            : "#fff",
                      fontWeight: isHeader || isTitle ? 700 : 400,
                      textAlign:
                        /^\d+$/.test(text) && text.length < 3
                          ? "right"
                          : "left",
                      outline: isSelected
                        ? `2px solid ${EXCEL_GREEN}`
                        : undefined,
                      outlineOffset: -2,
                      position: sheet.notes ? "relative" : undefined,
                    }}
                  >
                    {isHeader && column?.required ? (
                      <>
                        {column.label} <span className="text-red-600">*</span>
                      </>
                    ) : (
                      text
                    )}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * ตัวอย่างไฟล์นำเข้าที่หน้าตาเหมือนหน้าจอ Excel (สมุดงานเดียวกับแบบฟอร์ม)
 * เปิดที่ชีตของขั้นปัจจุบัน สลับชีตได้ และคลิกช่องเพื่อดูค่าในแถบสูตร
 */
export function ExcelSheetPreview({ initialSheet }: { initialSheet: string }) {
  const initialIndex = Math.max(
    EXAMPLE_WORKBOOK.findIndex((item) => item.name === initialSheet),
    0,
  );
  const [sheetIndex, setSheetIndex] = useState(initialIndex);
  const [selected, setSelected] = useState<CellRef>({ row: 0, col: 0 });
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const sheet = EXAMPLE_WORKBOOK[sheetIndex] ?? EXAMPLE_WORKBOOK[0];

  const handleDownload = async () => {
    setDownloading(true);
    setDownloadError("");
    try {
      await downloadImportWorkbook(true);
    } catch {
      setDownloadError("ดาวน์โหลดตัวอย่างไม่สำเร็จ ลองอีกครั้ง");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-3">
      <div
        className="overflow-hidden rounded-lg border shadow-sm"
        style={{ borderColor: GRID }}
      >
        <div
          className="flex items-center gap-2 border-b bg-[#f3f3f3] px-2 py-1 text-[13px]"
          style={{ borderColor: GRID }}
        >
          <span
            className="w-14 shrink-0 rounded-sm border bg-white px-1.5 py-0.5 text-slate-700"
            style={{ borderColor: GRID }}
            aria-label="ช่องที่เลือก"
          >
            {columnLetter(selected.col)}
            {selected.row + 1}
          </span>
          <span className="shrink-0 italic text-slate-600" aria-hidden="true">
            fx
          </span>
          <span
            className="min-w-0 flex-1 truncate rounded-sm border bg-white px-1.5 py-0.5 text-slate-900"
            style={{ borderColor: GRID }}
            aria-label="ค่าในช่อง"
          >
            {cellText(sheet, selected) || " "}
          </span>
        </div>

        <div role="region" aria-label="ตารางตัวอย่างไฟล์" tabIndex={0} className="max-h-[360px] overflow-auto bg-white focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-blue-700">
          <SheetGrid sheet={sheet} selected={selected} onSelect={setSelected} />
        </div>

        <div
          role="tablist"
          aria-label="ชีตในไฟล์"
          className="flex items-end gap-0.5 overflow-x-auto border-t bg-[#f3f3f3] px-2"
          style={{ borderColor: GRID }}
        >
          {EXAMPLE_WORKBOOK.map((item, index) => {
            const active = index === sheetIndex;
            return (
              <button
                key={item.name}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setSheetIndex(index);
                  setSelected({ row: 0, col: 0 });
                }}
                className="-mt-px whitespace-nowrap px-4 py-1.5 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0057A8]"
                style={{
                  background: active ? "#fff" : "transparent",
                  color: active ? EXCEL_GREEN : "#444",
                  fontWeight: active ? 700 : 400,
                  borderBottom: active
                    ? `2px solid ${EXCEL_GREEN}`
                    : "2px solid transparent",
                }}
              >
                {item.name}
              </button>
            );
          })}
        </div>
      </div>

      <div className="ui-split-row flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
          <li className="inline-flex items-center gap-1.5">
            <span
              className="h-3 w-3 rounded-sm border"
              style={{ background: HEADER_FILL, borderColor: GRID }}
            />
            แถว 1 คือหัวตาราง พิมพ์ชื่อคอลัมน์ให้ตรงตามนี้
          </li>
          <li>
            <span className="font-semibold text-red-600">*</span> ต้องกรอก
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span
              className="h-3 w-3 rounded-sm border"
              style={{ background: LINK_FILL, borderColor: GRID }}
            />
            ชื่ออาจารย์ในชีต 3 ต้องตรงกับชีต 1 แถวที่เว้นใช้ชื่อจากแถวบน
          </li>
          <li>ข้อมูลในตัวอย่างเป็นข้อมูลสมมติ</li>
        </ul>
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={downloading}
          className={`${UI_BUTTON_SECONDARY} inline-flex shrink-0 items-center justify-center gap-2`}
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          {downloading ? "กำลังสร้างไฟล์…" : "ดาวน์โหลดไฟล์ตัวอย่าง"}
        </button>
      </div>
      {downloadError && <p className="text-sm text-red-600">{downloadError}</p>}
    </div>
  );
}
