"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import {
  clearSiteMediaCache,
  readSiteMediaCache,
  writeSiteMediaCache,
} from "@/lib/site-media-cache";
import { fetchPublicSiteMedia, type SiteMediaItemDto, type SiteMediaSlot } from "@/lib/site-media-api";

const EMPTY_SITE_MEDIA_ITEMS: SiteMediaItemDto[] = [];

/** ใช้แคชของช่องที่เปิดอยู่ และคงสื่อชุดนั้นไว้ระหว่างอัปเดต */
export function usePublicSiteMedia(slot: SiteMediaSlot, homePreview = false) {
  const key = `${slot}:${homePreview}`;
  const [result, setResult] = useState<{ key: string; items: SiteMediaItemDto[] }>();

  useLayoutEffect(() => {
    const cached = readSiteMediaCache(slot, homePreview);
    if (!cached) {
      return;
    }
    setResult({ key, items: cached });
  }, [key, slot, homePreview]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const fresh = await fetchPublicSiteMedia(slot, homePreview);
      if (cancelled) {
        return;
      }
      if (fresh) {
        writeSiteMediaCache(slot, fresh, homePreview);
        setResult({ key, items: fresh });
      } else {
        setResult((previous) => previous?.key === key ? previous : { key, items: [] });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [key, slot, homePreview]);

  const current = result?.key === key ? result : undefined;
  return { items: current?.items ?? EMPTY_SITE_MEDIA_ITEMS, isLoading: !current };
}

/** ล้างแคชเมื่อฝ่ายพัฒนานักศึกษาแก้สื่อ เพื่อให้หน้าสาธารณะแสดงข้อมูลล่าสุด */
export function invalidatePublicSiteMediaCache(slot?: SiteMediaSlot): void {
  clearSiteMediaCache(slot);
}
