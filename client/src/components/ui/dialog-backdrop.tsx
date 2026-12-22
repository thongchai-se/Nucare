import { createElement, type PointerEvent } from "react";
import { UI_DIALOG_BACKDROP } from "@/lib/ui-classes";

/** กันการคลิกทะลุและรักษาโฟกัสในกล่องเมื่อกดพื้นที่ด้านนอก */
export function DialogBackdrop({ className = `absolute inset-0 ${UI_DIALOG_BACKDROP}` }: { className?: string }) {
  return createElement("div", {
    "aria-hidden": true,
    className,
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => event.preventDefault(),
  });
}
