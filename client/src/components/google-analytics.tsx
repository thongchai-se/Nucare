"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useSiteSettings } from "@/context/site-settings.context";
import {
  analyticsCookieNames, COOKIE_PREFERENCES_EVENT, COOKIE_PREFERENCES_KEY, hasAnalyticsConsent, isAnalyticsPath,
} from "@/lib/analytics-consent";

type AnalyticsWindow = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void } & Record<`ga-disable-${string}`, boolean>;

const readConsent = () => {
  try {
    return hasAnalyticsConsent(window.localStorage.getItem(COOKIE_PREFERENCES_KEY));
  } catch {
    return false;
  }
};

/** ลบคุกกี้ของ Google ทั้งที่ผูกกับโฮสต์นี้และโดเมนแม่ */
function clearAnalyticsCookies() {
  const parts = window.location.hostname.split(".");
  const domains = parts.map((_, index) => parts.slice(index).join("."));
  for (const name of analyticsCookieNames(document.cookie)) {
    document.cookie = `${name}=; Max-Age=0; path=/`;
    for (const domain of domains) document.cookie = `${name}=; Max-Age=0; path=/; domain=${domain}`;
  }
}

/** โหลดสคริปต์ครั้งเดียว ปิดการส่งหน้าอัตโนมัติและสัญญาณโฆษณา */
function startAnalytics(target: AnalyticsWindow, id: string) {
  if (target.gtag) return target.gtag;
  const layer = target.dataLayer = target.dataLayer ?? [];
  // Google อ่านเฉพาะ Arguments ไม่ใช่ array ปกติ
  const gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    layer.push(arguments);
  } as (...args: unknown[]) => void;
  target.gtag = gtag;
  gtag("js", new Date());
  gtag("config", id, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.append(script);
  return gtag;
}

/** สถิติผู้เข้าชมหน้าสาธารณะ ทำงานเฉพาะเมื่อแอดมินตั้งรหัสและผู้ใช้ยอมรับคุกกี้วิเคราะห์ */
export function GoogleAnalytics() {
  const { settings } = useSiteSettings();
  const path = usePathname();
  const id = settings.gaMeasurementId;
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    const sync = () => {
      const next = readConsent();
      setAllowed(next);
      if (!next) clearAnalyticsCookies();
    };
    sync();
    window.addEventListener(COOKIE_PREFERENCES_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(COOKIE_PREFERENCES_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  useEffect(() => {
    if (!id) return;
    const target = window as unknown as AnalyticsWindow;
    const active = allowed && isAnalyticsPath(path);
    target[`ga-disable-${id}`] = !active;
    if (!active) return;
    // ส่งเฉพาะที่อยู่หน้า ตัด query และหน้าก่อนหน้าในเว็บออก
    const referrer = document.referrer.startsWith(window.location.origin) ? "" : document.referrer;
    startAnalytics(target, id)("event", "page_view", {
      page_location: `${window.location.origin}${path}`, page_title: document.title, page_referrer: referrer,
    });
  }, [allowed, id, path]);

  return null;
}
