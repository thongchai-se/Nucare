"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/context/auth.context";
import { useSiteSettings } from "@/context/site-settings.context";
import {
  facultyBrandNavy,
  facultyBrandOrange,
  facultyEnglishBanner,
  facultyName,
  universityName,
} from "@/lib/brand";
import { hasPendingDocumentPreview } from "./document-loading-preview";
import styles from "./heart-loader.module.css";

const heartPath =
  "M-28.73 167.2c26.43 9.21 68.46-9.46 85.45-12.03 18.45-2.78 32.82 4.86 28.75 9.83-3.82 4.66-25.77-21.18-14.81-31.5 9.54-8.98 17.64 10.64 16.42 17.06-1.51-6.2 2.95-26.6 14.74-22.11 11.7 4.46-4.33 49.03-15.44 44.08-6.97-3.1 15.44-16.26 26.1-16 23.03.56 55.6 27.51 126.63 3.36";

function DocumentLoader() {
  const glowId = useId();

  return (
    <div
      data-document-loading=""
      role="status"
      className="grid min-h-screen min-h-svh place-items-center bg-[#f4f9ff] px-4 py-6"
    >
      <div aria-hidden="true" className="flex w-full flex-col items-center gap-3 sm:gap-5">
        <svg className={styles.heart} viewBox="-5 -5 278 56" width="278" height="56" focusable="false">
          <defs>
            <filter id={glowId}>
              <feGaussianBlur stdDeviation="1.6" />
            </filter>
          </defs>
          <g transform="translate(29.1 -127.42)">
            <path className={styles.line} pathLength="1" d={heartPath} />
            <path className={styles.point} pathLength="1" d={heartPath} filter={`url(#${glowId})`} />
          </g>
        </svg>
        <div className="flex flex-col items-center gap-2.5 text-center sm:gap-3">
          <span className="font-display text-[clamp(2.25rem,7vw,4rem)] font-medium leading-none tracking-tight text-[#112f55]">
            Nu<span style={{ color: facultyBrandNavy }}>care</span>
          </span>
          <div className="space-y-1.5">
            <p className="font-display text-[19px] font-bold leading-snug sm:text-[22px]">
              <span className="inline-block" style={{ color: facultyBrandNavy }}>{facultyName}</span>{" "}
              <span className="inline-block" style={{ color: facultyBrandOrange }}>{universityName}</span>
            </p>
            <p lang="en" className="text-[11px] font-semibold tracking-wide text-slate-600 sm:text-xs">
              {facultyEnglishBanner}
            </p>
          </div>
        </div>
      </div>
      <span className="sr-only">กำลังโหลดหน้า</span>
    </div>
  );
}

/** คงหน้าหัวใจจนเอกสารและหน้าแรกพร้อมแสดง แล้วให้แต่ละส่วนจัดการการโหลดของตัวเอง */
export function DocumentLoadingBoundary({ children }: { children: ReactNode }) {
  const { loading: loadingSession } = useAuth();
  const { loading: loadingSettings } = useSiteSettings();
  const contentRef = useRef<HTMLDivElement>(null);
  const [documentReady, setDocumentReady] = useState(false);

  useEffect(() => {
    const content = contentRef.current;
    if (documentReady || loadingSession || loadingSettings || !content) return;

    const [navigation] = window.performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    let frame = 0;
    const checkReady = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (!hasPendingDocumentPreview(content, navigation?.type)) setDocumentReady(true);
      });
    };

    const observer = new MutationObserver(checkReady);
    observer.observe(content, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-page-loading", "data-loading-preview", "hidden", "style"],
    });
    checkReady();

    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [documentReady, loadingSession, loadingSettings]);

  return (
    <>
      {!documentReady ? <DocumentLoader /> : null}
      <div ref={contentRef} id="main-content" tabIndex={-1} className="min-h-screen" hidden={!documentReady}>
        {children}
      </div>
    </>
  );
}
