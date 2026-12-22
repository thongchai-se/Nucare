"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, type MouseEvent } from "react";
import { getPaginationScroller, restorePaginationPosition } from "./list-pagination-position";

type ListPaginationFooterProps = {
  total: number;
  rangeStart: number;
  rangeEnd: number;
  currentPage: number;
  canGoPrev: boolean;
  canGoNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  pending?: boolean;
  /** ใส่คู่กันเมื่อรายการยาว จะเลือกข้ามไปหน้าที่ต้องการได้ */
  totalPages?: number;
  onPageChange?: (page: number) => void;
  /** ตารางปกติแสดงสรุปช่วงรายการ — แผงแคบ/ไซด์บาร์ปิดได้ */
  showSummary?: boolean;
  className?: string;
};

const navControlClass =
  "inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 aria-disabled:cursor-default aria-disabled:text-slate-300 aria-disabled:hover:bg-transparent";

/**
 * แสดงส่วนท้ายตารางเฉพาะเมื่อมีหน้าอื่นให้ไป และสรุปช่วงรายการเมื่อเปิดใช้
 */
export function ListPaginationFooter({
  total,
  rangeStart,
  rangeEnd,
  currentPage,
  canGoPrev,
  canGoNext,
  onPrev,
  onNext,
  pending = false,
  totalPages = 0,
  onPageChange,
  showSummary = true,
  className = "",
}: ListPaginationFooterProps) {
  const anchorRef = useRef<{
    button: HTMLButtonElement;
    scroller: Element | null;
    top: number;
    page: number;
    listener: AbortController;
  } | null>(null);

  useLayoutEffect(() => () => anchorRef.current?.listener.abort(), []);

  useLayoutEffect(() => {
    if (pending) return;
    const anchor = anchorRef.current;
    anchor?.listener.abort();
    anchorRef.current = null;
    if (anchor && anchor.page !== currentPage && anchor.button.isConnected) {
      restorePaginationPosition(anchor.button, anchor.scroller, anchor.top);
    }
  }, [pending, currentPage, rangeStart, rangeEnd, total]);

  function changePage(event: MouseEvent<HTMLButtonElement>, allowed: boolean, change: () => void) {
    if (pending || !allowed) return;
    const button = event.currentTarget;
    const scroller = getPaginationScroller(button);
    const scrollTop = scroller?.scrollTop;
    const listener = new AbortController();
    anchorRef.current?.listener.abort();
    anchorRef.current = { button, scroller, top: button.getBoundingClientRect().top, page: currentPage, listener };
    const scrollTarget = scroller === button.ownerDocument.scrollingElement ? button.ownerDocument : scroller;
    const cancelAnchor = () => {
      listener.abort();
      anchorRef.current = null;
    };
    scrollTarget?.addEventListener("scroll", () => {
      if (scroller?.scrollTop !== scrollTop) cancelAnchor();
    }, { signal: listener.signal });
    button.ownerDocument.addEventListener("focusin", (focusEvent) => {
      if (focusEvent.target !== button) cancelAnchor();
    }, { signal: listener.signal });
    change();
  }

  if (total <= 0 || (!canGoPrev && !canGoNext)) {
    return null;
  }

  return (
    <div
      className={`flex flex-col gap-3 border-t border-slate-200 bg-slate-50/80 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:px-5 ${
        showSummary ? "sm:justify-between" : "sm:justify-center"
      } ${className}`}
    >
      {showSummary ? (
        <p className="whitespace-nowrap text-sm tabular-nums text-slate-500">
          แสดง{" "}
          <span className="font-medium text-slate-700">
            {rangeStart}-{rangeEnd}
          </span>{" "}
          จาก <span className="font-medium text-slate-700">{total}</span> รายการ
        </p>
      ) : null}

      <nav
        className="inline-flex w-fit max-w-full shrink-0 items-center gap-0.5 self-center rounded-xl border border-slate-200 bg-white p-1 shadow-sm sm:self-auto"
        aria-label="เปลี่ยนหน้า"
        aria-busy={pending || undefined}
      >
        <button
          type="button"
          aria-disabled={pending || !canGoPrev}
          tabIndex={canGoPrev ? undefined : -1}
          onClick={(event) => changePage(event, canGoPrev, onPrev)}
          className={navControlClass}
          aria-label="หน้าก่อนหน้า"
        >
          <ChevronLeft className="ui-arrow ui-arrow-back h-4 w-4 shrink-0" aria-hidden />
          ก่อนหน้า
        </button>

        {onPageChange && totalPages > 2 ? (
          <span className="inline-flex items-center gap-1.5 px-1 text-sm tabular-nums text-slate-600">
            <select
              aria-label={`เลือกหน้า มีทั้งหมด ${totalPages} หน้า`}
              value={currentPage}
              onChange={(event) => { if (!pending) onPageChange(Number(event.target.value)); }}
              className="h-8 rounded-lg border border-slate-300 bg-white px-1.5 font-semibold text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40"
            >
              {Array.from({ length: totalPages }, (_, page) => <option key={page} value={page + 1}>{page + 1}</option>)}
            </select>
            จาก {totalPages}
          </span>
        ) : <span
          className="inline-flex h-8 min-w-10 items-center justify-center rounded-lg bg-[#0057A8] px-1 text-sm font-semibold tabular-nums text-white"
          aria-current="page"
          aria-label={`หน้า ${currentPage}`}
          aria-live="polite"
        >
          {currentPage}
        </span>}

        <button
          type="button"
          aria-disabled={pending || !canGoNext}
          tabIndex={canGoNext ? undefined : -1}
          onClick={(event) => changePage(event, canGoNext, onNext)}
          className={navControlClass}
          aria-label="หน้าถัดไป"
        >
          ถัดไป
          <ChevronRight className="ui-arrow h-4 w-4 shrink-0" aria-hidden />
        </button>
      </nav>
    </div>
  );
}
