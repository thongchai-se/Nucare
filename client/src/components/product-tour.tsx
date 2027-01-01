"use client";

import "driver.js/dist/driver.css";
import "./product-tour.css";
import type { Driver } from "driver.js";
import { CircleHelp } from "lucide-react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";
import { useServiceEvaluationPopup } from "@/components/service-evaluation/evaluation-popup";
import { useAuth } from "@/context/auth.context";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { hasSeenTour, markTourSeen, placeTourSteps, tourPage, tourPageOf, tourRoleOf, type Locator, type TourRole } from "@/lib/product-tour";

const READY_CHECK_MS = 500;
const EDGE_GAP_PX = 12;
/** กล่องที่ผู้ใช้ต้องจัดการก่อน และโครงหน้าที่ยังโหลดไม่เสร็จ */
const BUSY_SELECTORS = ['[role="dialog"][aria-modal="true"]', '[aria-labelledby="cookie-banner-title"]', ".loading-shape"];

const TRIGGER_ATTRIBUTES = ["aria-haspopup", "aria-expanded", "aria-controls"];

const labelOf = (element: Element) => (element.getAttribute("aria-label") ?? element.textContent ?? "").trim();
/** จุดเดียวกันอาจมีทั้งแบบคอมและมือถือ ใช้ตัวที่เห็นอยู่ */
function findVisible({ selector, text, closest }: Locator): Element | undefined {
  const found = [...document.querySelectorAll(selector)].find((element) =>
    (element.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) ?? element.getClientRects().length > 0) && (!text || labelOf(element).startsWith(text)));
  return (closest === "parent" ? found?.parentElement : closest ? found?.closest(closest) ?? found?.parentElement : found) ?? undefined;
}
const isVisible = (locator: Locator) => Boolean(findVisible(locator));
const currentPage = (role: TourRole) => tourPageOf(role, window.location.pathname, window.location.search);

/** ปุ่มวิธีใช้งานบนแถบบน สอนเฉพาะหน้าที่เปิดอยู่ เปิดเองครั้งแรกของแต่ละหน้า แล้วกดดูซ้ำได้ทุกเมื่อ */
export function ProductTourButton() {
  const pathname = usePathname();
  const role = tourRoleOf(pathname);
  const { user } = useAuth();
  const userId = user?.id;
  const { pushToast } = useDashboardToast();
  const evaluationPopup = useServiceEvaluationPopup();
  const tour = useRef<Driver | null>(null);
  const tourPageName = useRef("");
  const starting = useRef(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const start = useCallback(async (): Promise<boolean> => {
    if (!role || !userId || starting.current || tour.current?.isActive()) return false;
    starting.current = true;
    try {
      const { driver } = await import("driver.js");
      const page = currentPage(role);
      const steps = placeTourSteps(tourPage(role, page).steps, isVisible);
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!steps.length) return false;
      tourPageName.current = page;
      tour.current = driver({
        animate: !reduceMotion,
        duration: 250,
        smoothScroll: !reduceMotion,
        scrollIntoView: { block: "center" },
        overlayColor: "#0f172a",
        overlayOpacity: 0.6,
        // กดพลาดนอกกล่องต้องไม่ทำให้ทัวร์หายไป และกดเมนูที่ชี้อยู่ต้องไม่พาออกจากหน้า
        overlayClickBehavior: "none",
        disableActiveInteraction: true,
        skipMissingElement: true,
        stagePadding: 6,
        stageRadius: 12,
        popoverClass: "nucare-tour",
        showProgress: true,
        progressText: "{{current}}/{{total}}",
        nextBtnText: "ถัดไป",
        prevBtnText: "ย้อนกลับ",
        doneBtnText: "เสร็จสิ้น",
        closeBtnLabel: "ข้ามวิธีใช้งาน",
        onPopoverRender: ({ closeButton, footerButtons }) => {
          closeButton.textContent = "ข้าม";
          footerButtons.prepend(closeButton);
        },
        // ไลบรารีใส่ aria ของปุ่มเปิดกล่องให้จุดที่ชี้ ซึ่งผิดความหมายเมื่อจุดนั้นเป็นตารางหรือช่องค้นหา
        onHighlighted: (element) => {
          // จุดที่มี aria ของตัวเองอยู่แล้ว ไลบรารีไม่แตะ จึงต้องไม่ลบ
          if (element?.getAttribute("aria-controls") !== "driver-popover-content") return;
          for (const name of TRIGGER_ATTRIBUTES) element.removeAttribute(name);
        },
        // ไลบรารีวัดความกว้างรวมแถบเลื่อน กล่องด้านขวาจึงทับจุดที่ชี้ และกล่องที่ชิดขอบถูกแถบเลื่อนบัง
        onPopoverPositioned: ({ wrapper, arrow }) => {
          wrapper.style.translate = arrow.style.translate = "";
          const pageRight = document.body.getBoundingClientRect().right;
          if (parseFloat(wrapper.style.right)) {
            wrapper.style.translate = `${window.innerWidth - pageRight}px 0`;
            return;
          }
          const overflow = wrapper.getBoundingClientRect().right - (pageRight - EDGE_GAP_PX);
          if (overflow <= 0) return;
          wrapper.style.translate = `${-overflow}px 0`;
          arrow.style.translate = `${overflow}px 0`;
        },
        // ออกจากหน้ากลางทางไม่ถือว่าดูแล้ว
        onDestroyed: (_element, _step, { reason }) => {
          if (reason === "api" || reason === "replaced") return;
          markTourSeen(userId, role, page);
          // ให้คนที่ใช้คีย์บอร์ดทำต่อจากปุ่มนี้ ไม่ต้องเริ่มจากบนสุดของหน้า
          buttonRef.current?.focus({ preventScroll: true });
        },
        steps: steps.map(({ locator, title, text, side }, index) => ({
          element: () => findVisible(locator) as Element,
          popover: {
            title,
            description: text,
            side,
            showButtons: [
              "next",
              ...(index ? ["previous" as const] : []),
              ...(index < steps.length - 1 ? ["close" as const] : []),
            ],
          },
        })),
      });
      tour.current.drive();
      return true;
    } finally {
      starting.current = false;
    }
  }, [role, userId]);

  // เปลี่ยนหน้าหรือเปลี่ยนบัญชีแล้วจุดที่ชี้อยู่ไม่มีอีก จึงปิดทัวร์
  useEffect(() => () => {
    tour.current?.destroy();
    tour.current = null;
  }, [pathname, start]);

  // หน้าของบุคลากรเปลี่ยนด้วย ?view= โดยปุ่มนี้ไม่ถูกสร้างใหม่ จึงเทียบที่อยู่เป็นระยะ
  useEffect(() => {
    if (!role || !userId) return;
    let calmChecks = 0;
    let lastPage = "";
    const timer = window.setInterval(() => {
      const page = currentPage(role);
      if (tour.current?.isActive()) {
        if (page !== tourPageName.current) tour.current.destroy();
        return;
      }
      if (page !== lastPage) {
        lastPage = page;
        calmChecks = 0;
      }
      if (evaluationPopup || tourPage(role, page).manual || hasSeenTour(userId, role, page)) return;
      const ready = document.visibilityState === "visible" && !BUSY_SELECTORS.some((selector) => isVisible({ selector }));
      // รอให้นิ่งสองรอบ เพราะป๊อปอัปประกาศเปิดหลังข้อมูลหน้าแรกมาครบ
      calmChecks = ready ? calmChecks + 1 : 0;
      if (calmChecks < 2) return;
      calmChecks = 0;
      // โหลดไม่สำเร็จไม่ต้องแจ้ง ผู้ใช้ยังกดปุ่มเปิดเองได้
      void start().catch(() => undefined);
    }, READY_CHECK_MS);
    return () => window.clearInterval(timer);
  }, [evaluationPopup, role, start, userId]);

  const openByUser = async () => {
    try {
      if (!await start() && !tour.current?.isActive()) pushToast({ title: "หน้านี้ยังโหลดไม่เสร็จ ลองกดอีกครั้ง", tone: "info" });
    } catch {
      pushToast({ title: "เปิดวิธีใช้งานไม่สำเร็จ กรุณาลองใหม่", tone: "error" });
    }
  };

  if (!role || !userId) return null;

  return (
    <button
      ref={buttonRef}
      type="button"
      data-tour="help"
      aria-label="วิธีใช้งาน"
      title="วิธีใช้งาน"
      onClick={() => void openByUser()}
      className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0057A8] motion-reduce:transition-none sm:px-3"
    >
      <CircleHelp className="size-5 shrink-0" aria-hidden />
      <span className="hidden sm:inline">วิธีใช้งาน</span>
    </button>
  );
}
