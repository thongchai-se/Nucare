"use client";

import { useLayoutEffect, type MutableRefObject } from "react";
import { useRouter } from "next/navigation";
import { registerPageExitHistory } from "@/lib/page-exit-history";

export type PageExitAction = () => void | Promise<void>;
export type PageExitRequest = (proceed: PageExitAction) => void;
export type PageExitGuardRef = MutableRefObject<PageExitRequest | null>;

/** พักการนำทางจนผู้ใช้ตัดสินใจ และใช้กล่องของเบราว์เซอร์เมื่อกำลังปิดเอกสาร */
export function usePageExitGuard(active: boolean, requestExit: PageExitRequest, guardRef?: PageExitGuardRef, onPageHide?: () => void) {
  const router = useRouter();

  useLayoutEffect(() => {
    if (!active) return;
    if (guardRef) guardRef.current = requestExit;
    const current = new URL(window.location.href);
    const retainedState = window.history.state;
    let continuing = false;
    const samePage = (destination: URL) => destination.origin === current.origin &&
      destination.pathname === current.pathname && destination.search === current.search;

    const afterConfirmation = (navigate: PageExitAction) => requestExit(() => {
      continuing = true;
      return navigate();
    });

    const handleClick = (event: MouseEvent) => {
      if (continuing || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
      const destination = new URL(link.href);
      if (!/^https?:$/.test(destination.protocol) || samePage(destination)) return;
      event.preventDefault();
      event.stopPropagation();
      link.focus({ preventScroll: true });
      afterConfirmation(() => {
        if (destination.origin === current.origin) router.push(destination.href);
        else window.location.assign(destination.href);
      });
    };

    const handleBackOrForward = (event: PopStateEvent) => {
      if (continuing || samePage(new URL(window.location.href))) return;
      // คืน URL ของหน้าที่กำลังใช้อยู่ก่อนที่ Next จะนำทางไปยังรายการในประวัติ
      event.stopImmediatePropagation();
      window.history.pushState(retainedState, "", current.href);
      afterConfirmation(() => window.history.back());
    };

    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (continuing) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const pageHide = () => { if (!continuing) onPageHide?.(); };

    document.addEventListener("click", handleClick, true);
    const unregisterPageExitHistory = registerPageExitHistory(handleBackOrForward);
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("pagehide", pageHide);
    return () => {
      if (guardRef?.current === requestExit) guardRef.current = null;
      document.removeEventListener("click", handleClick, true);
      unregisterPageExitHistory();
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("pagehide", pageHide);
    };
  }, [active, guardRef, onPageHide, requestExit, router]);
}
