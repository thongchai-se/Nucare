"use client";

import { useEffect, useRef, type RefObject } from "react";

const focusableSelector = 'a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]';
const activePanels: HTMLElement[] = [];

/** จำกัดโฟกัสไว้ใน dialog ชั้นบนสุด และคืนให้ตัวเปิดเมื่อปิด */
export function useDialogFocus(
  panelRef: RefObject<HTMLElement | null>,
  open: boolean,
  onDismiss?: () => void,
  fallbackFocusRef?: RefObject<HTMLElement | null>,
): void {
  const dismissRef = useRef(onDismiss);
  useEffect(() => { dismissRef.current = onDismiss; }, [onDismiss]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;

    const trigger = document.activeElement;
    const fallbackTrigger = fallbackFocusRef?.current;
    activePanels.push(panel);
    const initialFocus = panel.querySelector<HTMLElement>("[data-dialog-initial-focus]");
    if (!panel.contains(trigger)) (initialFocus ?? panel).focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || activePanels.at(-1) !== panel) return;
      if (event.key === "Escape") {
        if (dismissRef.current) {
          event.preventDefault();
          dismissRef.current();
        }
        return;
      }
      if (event.key !== "Tab") return;

      const controls = Array.from(panel.querySelectorAll<HTMLElement>(focusableSelector)).filter(
        (element) => element.tabIndex >= 0 && !element.matches(":disabled") &&
          !element.closest('[inert], [aria-hidden="true"]') && element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility === "visible",
      );
      const first = controls[0];
      const last = controls.at(-1);
      const activeIndex = controls.indexOf(document.activeElement as HTMLElement);
      const atBoundary = activeIndex < 0 || (event.shiftKey ? activeIndex === 0 : activeIndex === controls.length - 1);
      if (atBoundary) {
        event.preventDefault();
        ((event.shiftKey ? last : first) ?? panel).focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const wasTop = activePanels.at(-1) === panel;
      activePanels.splice(activePanels.lastIndexOf(panel), 1);
      if (!wasTop) return;
      const parentPanel = activePanels.at(-1);
      if (trigger instanceof HTMLElement && trigger !== document.body && trigger.isConnected && !trigger.closest("[inert]") &&
          (!parentPanel || parentPanel.contains(trigger))) {
        trigger.focus({ preventScroll: true });
      } else {
        (parentPanel ?? fallbackTrigger)?.focus({ preventScroll: true });
      }
    };
  }, [open, panelRef, fallbackFocusRef]);
}
