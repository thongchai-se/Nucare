"use client";

import { useEffect, useState } from "react";
import { isAnnouncementSnoozed, makeAnnouncementSnooze } from "@/lib/site-announcements";

const tabDismissals = new Map<string, string>();

/** จำการปิดตามขอบเขตที่กำหนด และพักการแสดงฉบับเดิมตามจำนวนวัน */
export function useAnnouncementVisibility(
  scope: string | null,
  revision: string | null,
  dismissForTab = false,
) {
  const storageKey = scope && revision ? `nucare-announcement:${scope}` : null;
  const identity = storageKey && revision ? JSON.stringify([storageKey, revision]) : null;
  const [checked, setChecked] = useState<{ identity: string; snoozed: boolean } | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    if (!storageKey || !identity || !revision) return;
    let snoozed = false;
    try {
      snoozed = isAnnouncementSnoozed(window.localStorage.getItem(storageKey), revision, Date.now());
    } catch {
      // ยังปิดได้ตามปกติเมื่อเบราว์เซอร์ไม่อนุญาตให้ใช้พื้นที่จัดเก็บ
    }
    if (dismissForTab) {
      snoozed ||= tabDismissals.get(storageKey) === revision;
      try {
        snoozed ||= window.sessionStorage.getItem(storageKey) === revision;
      } catch {
        // ใช้ค่าที่จำในหน่วยความจำระหว่างเปลี่ยนหน้า
      }
    }
    setChecked({ identity, snoozed });
  }, [dismissForTab, identity, revision, storageKey]);

  const dismiss = (days?: number) => {
    if (!identity || !storageKey || !revision) return;
    setDismissed(identity);
    if (days !== undefined) {
      try {
        window.localStorage.setItem(storageKey, makeAnnouncementSnooze(revision, days, Date.now()));
      } catch {
        // คงการปิดไว้สำหรับการเข้าหน้านี้
      }
    } else if (dismissForTab) {
      tabDismissals.set(storageKey, revision);
      try {
        window.sessionStorage.setItem(storageKey, revision);
      } catch {
        // ใช้ค่าที่จำในหน่วยความจำระหว่างเปลี่ยนหน้า
      }
    }
  };

  return { visible: Boolean(identity && checked?.identity === identity && !checked.snoozed && dismissed !== identity), dismiss };
}
