/* @jsxRuntime automatic */
import type { ReactNode } from "react";

const panelClassName = "min-w-0 rounded-2xl border border-slate-200 bg-white";

type PlaceholderVariant = "dashboard" | "dashboard-chart" | "dashboard-panels" | "list" | "table" | "cards" | "media" | "form" | "chart" | "chat" | "text";

export function SkeletonBlock({ className }: { className: string }) {
  return <div aria-hidden="true" className={`loading-shape ${className}`} />;
}

/** ให้โปรแกรมอ่านหน้าจอรับสถานะหนึ่งครั้งต่อพื้นที่ โดยข้ามรูปทรงตัวอย่าง */
export function SkeletonRegion({ children, label = "กำลังโหลดข้อมูล", className = "", fullPage = false }: {
  children: ReactNode;
  label?: string;
  className?: string;
  fullPage?: boolean;
}) {
  return (
    <div data-loading-preview="" data-page-loading={fullPage ? "" : undefined} className={className}>
      <span role="status" className="sr-only">{label}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

/** บอกสถานะการรีเฟรชขณะยังแสดงข้อมูลชุดเดิมได้ */
export function LoadingStatus({ label = "กำลังอัปเดตข้อมูล" }: { label?: string }) {
  return <span role="status" className="sr-only">{label}</span>;
}

function SkeletonLines({ className = "" }: { className?: string }) {
  return (
    <div className={`min-w-0 space-y-2 ${className}`}>
      <SkeletonBlock className="h-3 w-3/4 max-w-56" />
      <SkeletonBlock className="h-2.5 w-1/2 max-w-36" />
    </div>
  );
}

function CardPreviews({ media, rows, grid = "sm:grid-cols-2 lg:grid-cols-3" }: { media?: boolean; rows: number; grid?: string }) {
  return (
    <div className={`grid gap-4 ${grid}`}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={`${panelClassName} overflow-hidden`}>
          {media && <SkeletonBlock className="aspect-video rounded-none" />}
          <div className="space-y-3 p-4">
            {media ? <SkeletonLines /> : (
              <>
                <SkeletonBlock className="h-3 w-28 max-w-full" />
                <SkeletonBlock className="h-7 w-16" />
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** ขอบเขตของโครงแถว: การ์ดของตัวเอง ส่วนหนึ่งของการ์ดที่ครอบอยู่ หรือเต็มความสูงของรายการเดิม */
type RowFrame = "card" | "flush" | "fill";

const rowFrameClassName: Record<RowFrame, string> = {
  card: `${panelClassName} overflow-hidden`,
  flush: "min-w-0",
  fill: "flex h-full min-w-0 flex-col",
};

function RowPreviews({ table, rows, frame = "card" }: { table?: boolean; rows: number; frame?: RowFrame }) {
  const rowHeight = frame === "fill" ? "min-h-0 flex-1 overflow-hidden" : "min-h-16";
  const rowClassName = table
    ? "grid grid-cols-[minmax(0,1fr)_4rem] items-center gap-3 px-4 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_5rem]"
    : "flex items-center gap-3 px-4 py-3";

  return (
    <div className={`divide-y divide-slate-100 ${rowFrameClassName[frame]}`}>
      {table && (
        <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_5rem] gap-3 bg-slate-50 px-4 py-3 md:grid">
          {[0, 1, 2, 3].map((index) => <SkeletonBlock key={index} className="h-2.5 w-3/4 max-w-24" />)}
        </div>
      )}
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={`${rowClassName} ${rowHeight}`}>
          {table ? (
            <>
              <SkeletonLines />
              <SkeletonBlock className="hidden h-3 w-3/4 max-w-24 md:block" />
              <SkeletonBlock className="hidden h-3 w-3/4 max-w-24 md:block" />
              <SkeletonBlock className="h-7 w-full" />
            </>
          ) : (
            <>
              <SkeletonBlock className="size-9 shrink-0 rounded-full" />
              <SkeletonLines className="flex-1" />
            </>
          )}
        </div>
      ))}
    </div>
  );
}

function FormPreview({ rows }: { rows: number }) {
  return (
    <div className={`${panelClassName} space-y-5 p-4 sm:p-6`}>
      <SkeletonBlock className="h-5 w-40 max-w-full" />
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="space-y-2">
          <SkeletonBlock className="h-3 w-24 max-w-full" />
          <SkeletonBlock className={`w-full ${index === rows - 1 ? "h-20" : "h-11"}`} />
        </div>
      ))}
    </div>
  );
}

function ChartPreview() {
  return (
    <div className={`${panelClassName} space-y-4 p-4 sm:p-6`}>
      <SkeletonLines />
      <div className="flex h-44 items-end gap-2 border-b border-slate-200 px-2 sm:h-56 sm:gap-4">
        {["h-1/3", "h-2/3", "h-1/2", "h-5/6", "h-3/5", "h-2/3"].map((height, index) => (
          <SkeletonBlock key={index} className={`flex-1 rounded-b-none ${height}`} />
        ))}
      </div>
    </div>
  );
}

function ChatPreview({ rows }: { rows: number }) {
  return (
    <div className={`${panelClassName} flex min-h-64 flex-col gap-4 p-4 sm:p-6`}>
      {Array.from({ length: rows }, (_, index) => (
        <SkeletonBlock key={index} className={`h-9 max-w-64 rounded-xl ${index % 2 ? "ml-auto w-2/5" : "w-3/5"}`} />
      ))}
      <SkeletonBlock className="mt-auto h-11 w-full" />
    </div>
  );
}

function Preview({ variant, rows, frame }: { variant: PlaceholderVariant; rows?: number; frame?: RowFrame }) {
  switch (variant) {
    case "dashboard":
    case "dashboard-chart":
    case "dashboard-panels": return (
      <div className="space-y-5">
        <SkeletonBlock className="h-6 w-52 max-w-full" />
        {variant !== "dashboard-panels" && (
          <CardPreviews rows={4} grid={variant === "dashboard-chart" ? "sm:grid-cols-2 xl:grid-cols-4" : "grid-cols-2 md:grid-cols-4"} />
        )}
        {variant === "dashboard-chart" ? <ChartPreview /> : (
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            {variant === "dashboard-panels" ? (
              <div className={`${panelClassName} space-y-4 p-5`}>
                <SkeletonLines />
                <SkeletonBlock className="h-8 w-24" />
                <SkeletonBlock className="h-3 w-full" />
                <SkeletonBlock className="h-12 w-full" />
              </div>
            ) : <RowPreviews table rows={4} />}
            <RowPreviews rows={3} />
          </div>
        )}
      </div>
    );
    case "table": return <RowPreviews table rows={rows ?? 4} frame={frame} />;
    case "list": return <RowPreviews rows={rows ?? 3} frame={frame} />;
    case "cards": return <CardPreviews rows={rows ?? 3} />;
    case "media": return <CardPreviews media rows={rows ?? 3} />;
    case "form": return <FormPreview rows={rows ?? 3} />;
    case "chart": return <ChartPreview />;
    case "chat": return <ChatPreview rows={rows ?? 3} />;
    case "text": return <SkeletonBlock className="h-3 w-3/4 max-w-40" />;
  }
}

/** โครงกลางระหว่างเปลี่ยนเส้นทางหรือตรวจสิทธิ์ก่อนแสดงพื้นที่จริง */
export function PageLoader({ label = "กำลังโหลดหน้า", className = "" }: {
  label?: string;
  className?: string;
}) {
  return (
    <SkeletonRegion fullPage label={label} className={`min-h-screen bg-slate-50 ${className}`}>
      <div className="flex h-16 items-center gap-3 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
        <SkeletonBlock className="size-9 shrink-0 rounded-full" />
        <SkeletonBlock className="h-4 w-32" />
      </div>
      <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
        <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-8">
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <SkeletonBlock className="h-20 sm:h-24" />
              <SkeletonBlock className="h-20 sm:h-24" />
            </div>
            <div className="space-y-3">
              <SkeletonBlock className="h-4 w-40" />
              <SkeletonBlock className="h-40 sm:h-56" />
            </div>
            <div className="space-y-3">
              <SkeletonBlock className="h-4 w-32" />
              <SkeletonBlock className="h-28 sm:h-40" />
            </div>
          </div>
          <div className={`${panelClassName} flex min-h-64 flex-col gap-4 p-5 sm:p-6 lg:min-h-[27rem]`}>
            <SkeletonBlock className="h-7 w-28" />
            <SkeletonLines />
            <SkeletonBlock className="h-3 w-2/3" />
            <SkeletonBlock className="mt-auto h-10 w-full" />
          </div>
        </div>
      </div>
    </SkeletonRegion>
  );
}

/**
 * โครงรอข้อมูลเฉพาะพื้นที่ ปรับตามรูปแบบเนื้อหาที่จะปรากฏ
 * flush ใช้เมื่ออยู่ในการ์ดที่มีกรอบแล้ว ส่วน fill วางทับรายการเดิมขณะเปลี่ยนหน้า ใส่ rows เท่าจำนวนแถวเดิม
 * และให้กล่องที่ครอบเป็น relative
 */
export function InlineLoader({ label, variant = "list", rows, className = "", flush = false, fill = false }: {
  label?: string;
  variant?: PlaceholderVariant;
  rows?: number;
  className?: string;
  flush?: boolean;
  fill?: boolean;
}) {
  return (
    <SkeletonRegion label={label} className={fill ? `absolute inset-0 overflow-hidden [&>div]:h-full ${className}` : className}>
      <Preview variant={variant} rows={rows} frame={fill ? "fill" : flush ? "flush" : "card"} />
    </SkeletonRegion>
  );
}
