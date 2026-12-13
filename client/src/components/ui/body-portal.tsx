"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

type BodyPortalProps = {
  children: ReactNode;
};

/**
 * ย้ายโหนดไป document.body — ให้ fixed overlay ครอบเต็มจอ
 * ไม่โดน clip จาก shell ที่ overflow-y-auto / overflow-hidden
 */
export function BodyPortal({ children }: BodyPortalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return null;
  }

  return createPortal(children, document.body);
}
