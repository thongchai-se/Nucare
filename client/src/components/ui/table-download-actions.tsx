import { ConfirmDialog } from "@/components/confirm-dialog";
import { AnimatedDownloadButton } from "@/components/ui/animated-download-button";
import { InlineAlert } from "@/components/ui/inline-alert";
import type { useTableDownload } from "@/hooks/use-table-download";
import { UI_BUTTON_SECONDARY } from "@/lib/ui-classes";

const selectionButtonClass = `${UI_BUTTON_SECONDARY} min-h-11 whitespace-nowrap !px-4`;

export function TableDownloadActions({ download, subject, disabled = false, busy = false }: {
  download: ReturnType<typeof useTableDownload<unknown>>;
  subject: string;
  disabled?: boolean;
  busy?: boolean;
}) {
  const unavailable = disabled || download.total === 0;
  return (
    <div className="min-w-0 space-y-2">
      <ConfirmDialog
        open={!unavailable && download.pendingCount > 0}
        title={`ยืนยันดาวน์โหลด${subject}`}
        description={`ดาวน์โหลด${subject} ${download.pendingCount.toLocaleString("th-TH")} รายการเป็นไฟล์ CSV`}
        tone="primary"
        focusCancel
        confirmAction="download"
        confirmLabel="ยืนยันดาวน์โหลด"
        onCancel={download.cancel}
        onConfirm={download.confirm}
      />
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 sm:justify-end">
        <span role="status" className="basis-full text-sm tabular-nums text-slate-600 sm:basis-auto">
          {`เลือก ${download.selectedIds.size.toLocaleString("th-TH")} จาก ${download.total.toLocaleString("th-TH")} รายการ`}
          {busy ? <span className="sr-only"> กำลังดาวน์โหลด…</span> : null}
        </span>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={selectionButtonClass}
            disabled={unavailable || busy} onClick={download.selectAll}>
            เลือกทั้งหมด
          </button>
          <button type="button" className={selectionButtonClass}
            disabled={unavailable || busy || download.selectedIds.size === 0} onClick={download.clearSelection}>
            ยกเลิกเลือก
          </button>
        </div>
        <AnimatedDownloadButton aria-haspopup="dialog" disabled={unavailable} busy={busy} onClick={download.open} />
      </div>
      {download.error ? <InlineAlert>{download.error}</InlineAlert> : null}
    </div>
  );
}
