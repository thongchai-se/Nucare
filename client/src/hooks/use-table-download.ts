import { useState } from "react";
import { getTableDownloadSelection } from "@/lib/table-download";

const noSelection: ReadonlySet<string> = new Set();

/** ผูกตัวเลือกและรายการรอยืนยันกับชุดข้อมูลปัจจุบันเพื่อไม่ให้ข้ามตัวกรอง */
export function useTableDownload<Row>(rows: Row[], getId: (row: Row) => string, onExport: (rows: Row[]) => void) {
  const [selection, setSelection] = useState<{ source: Row[]; ids: ReadonlySet<string> }>();
  const [pending, setPending] = useState<{ source: Row[]; rows: Row[]; automatic: boolean }>();
  const [failedSource, setFailedSource] = useState<Row[]>();
  const selectedIds = selection?.source === rows ? selection.ids : noSelection;
  const confirmation = pending?.source === rows ? pending : undefined;
  const setIds = (ids: ReadonlySet<string>) => setSelection({ source: rows, ids });

  return {
    selectedIds,
    total: rows.length,
    pendingCount: confirmation?.rows.length ?? 0,
    error: failedSource === rows ? "ดาวน์โหลด CSV ไม่สำเร็จ กรุณาลองอีกครั้ง" : "",
    toggleRow: (id: string, checked: boolean) => {
      setSelection((current) => {
        const ids = new Set(current?.source === rows ? current.ids : noSelection);
        if (checked) ids.add(id);
        else ids.delete(id);
        return { source: rows, ids };
      });
    },
    selectAll: () => setIds(new Set(rows.map(getId))),
    clearSelection: () => setIds(noSelection),
    open: () => {
      const next = getTableDownloadSelection(rows, selectedIds, getId);
      if (!next.rows.length) return;
      setFailedSource(undefined);
      if (next.automatic) setIds(new Set(next.rows.map(getId)));
      setPending({ source: rows, ...next });
    },
    cancel: () => {
      if (confirmation?.automatic) setIds(noSelection);
      setPending(undefined);
    },
    confirm: () => {
      if (!confirmation) return;
      setPending(undefined);
      try {
        onExport(confirmation.rows);
      } catch {
        setFailedSource(rows);
      }
    },
  };
}
