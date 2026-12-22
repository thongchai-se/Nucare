"use client";

import { useEffect } from "react";
import { getConsultationPollDelay } from "@/lib/open-consultation";

/** ตรวจสถานะเฉพาะแท็บที่แสดงอยู่ และเริ่มจับเวลารอบใหม่เมื่อคำขอก่อนหน้าสิ้นสุด */
export function useConsultationPolling(
  task: (signal: AbortSignal) => Promise<boolean>,
  interval: number | null,
  immediate = false,
): void {
  useEffect(() => {
    if (interval === null) return;
    let active = true;
    let failures = 0;
    let timeout: number | undefined;
    let request: AbortController | null = null;

    const clear = () => {
      window.clearTimeout(timeout);
      request?.abort();
      request = null;
    };

    const schedule = (delay: number) => {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => { void run(); }, delay);
    };

    const run = async () => {
      if (!active || document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      let success = false;
      try {
        success = await task(controller.signal);
      } catch {
        success = false;
      } finally {
        if (request === controller) {
          request = null;
          failures = success ? 0 : failures + 1;
          if (active && !document.hidden) schedule(getConsultationPollDelay(interval, failures));
        }
      }
    };

    const syncVisibility = () => {
      if (document.hidden) clear();
      else if (!request) schedule(0);
    };

    if (!document.hidden) schedule(immediate ? 0 : interval);
    document.addEventListener("visibilitychange", syncVisibility);
    return () => {
      active = false;
      clear();
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, [immediate, interval, task]);
}
