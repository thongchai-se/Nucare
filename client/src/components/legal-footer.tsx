"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { AppBrand } from "@/components/app-brand";
import { useSiteSettings } from "@/context/site-settings.context";
import api from "@/lib/axios";
import { contentPageHref, type PublicPageLink } from "@/lib/content-pages";
import { KKU_PDPA_POLICY_URL, OPEN_COOKIE_SETTINGS_EVENT } from "@/lib/legal-links";

/** ลิงก์ไปหน้าที่แอดมินเผยแพร่ โหลดไม่ได้ให้ท้ายเว็บแสดงส่วนอื่นตามปกติ */
function useContentPageLinks() {
  const [links, setLinks] = useState<{ href: string; label: string }[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    api.get<{ pages: PublicPageLink[] }>("/api/site-settings/pages", { signal: controller.signal })
      .then(({ data }) => setLinks([
        ...(data.pages.some(({ kind }) => kind === "COURSE") ? [{ href: "/course", label: "หลักสูตร" }] : []),
        ...data.pages.filter(({ kind }) => kind === "PAGE").map((page) => ({ href: contentPageHref(page), label: page.title })),
      ]))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return links;
}

export default function LegalFooter({ compact = false }: { compact?: boolean }) {
  const { settings } = useSiteSettings();
  const pageLinks = useContentPageLinks();

  return (
    <footer className={`mt-auto border-t-4 border-[#278ACA] bg-blue-900 pb-8 text-white ${compact ? "pt-8 sm:pt-10 lg:pt-12" : "pt-16"}`}>
      <div className={`mx-auto ${compact ? "max-w-7xl px-4 sm:px-6 lg:px-8" : "max-w-[102rem] px-3 sm:px-4 lg:px-5"}`}>
        <div className={`grid grid-cols-1 md:grid-cols-3 ${compact ? "mb-8 gap-7 md:gap-8" : "mb-12 gap-10"}`}>
          <div className="col-span-1">
            <div className="mb-5">
              <AppBrand size="compact" tone="onDark" />
            </div>
            <p className="text-sm leading-relaxed text-blue-100">{settings.contactAddress}</p>
            {pageLinks.length ? (
              <ul className="mt-5 space-y-3 text-sm">
                {pageLinks.map(({ href, label }) => (
                  <li key={href}>
                    <Link href={href} className="flex items-center gap-2 text-blue-100 transition-colors [overflow-wrap:anywhere] hover:text-white">
                      <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" /> {label}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div>
            <h4 className="mb-5 inline-block border-b border-blue-700 pb-2 text-lg font-bold">สำหรับนักศึกษา</h4>
            <ul className="space-y-3 text-sm">
              <li>
                <Link href="/?auth=login" className="flex items-center gap-2 text-blue-100 transition-colors hover:text-white">
                  <ChevronRight className="h-4 w-4" /> ทำแบบประเมินสุขภาพจิต
                </Link>
              </li>
              <li>
                <Link href="/#pathways" className="flex items-center gap-2 text-blue-100 transition-colors hover:text-white">
                  <ChevronRight className="h-4 w-4" /> ติดต่ออาจารย์ที่ปรึกษา
                </Link>
              </li>
              {settings.studentAiChatEnabled && (
                <li>
                  <Link href="/#pathways" className="flex items-center gap-2 text-blue-100 transition-colors hover:text-white">
                    <ChevronRight className="h-4 w-4" /> แชทกับผู้ช่วย AI
                  </Link>
                </li>
              )}
            </ul>
          </div>

          <div>
            <h4 className="mb-5 inline-block border-b border-blue-700 pb-2 text-lg font-bold">{compact ? "ติดต่อเรา" : "Contact Us"}</h4>
            <ul className="space-y-3 text-sm text-blue-100">
              <li>
                โทร :{" "}
                <a href={`tel:${settings.contactPhoneTel}`} className="transition-colors hover:text-white">
                  {settings.contactPhoneDisplay}
                </a>
              </li>
              <li>FAX : {settings.contactFaxDisplay}</li>
              <li className="pt-2">
                <p className="font-semibold text-white">{settings.contactOfficeHoursLabel}</p>
                <p className="mt-1">{settings.contactOfficeHours}</p>
              </li>
            </ul>
          </div>
        </div>

        <div className="flex flex-col items-center justify-between gap-4 border-t border-blue-800 pt-6 text-xs text-blue-200 md:flex-row">
          <p>© 2026 {settings.facultyEnglishFullName}. All rights reserved.</p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <a
              href={KKU_PDPA_POLICY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-white"
            >
              นโยบายความเป็นส่วนตัว (Privacy)
            </a>
            <button type="button" aria-haspopup="dialog" className="min-h-11 transition-colors hover:text-white"
              onClick={() => window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT))}>
              ตั้งค่าคุกกี้
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
