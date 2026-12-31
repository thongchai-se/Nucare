"use client";

import { useCallback, useEffect, useState } from "react";

/** เปิดหน้าต่างพิมพ์เมื่อเอกสารใน .print-report แสดงแล้ว ชื่อไฟล์ PDF มาจาก filename */
export function usePrintDocument(filename: string) {
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!printing) return;
    // เบราว์เซอร์ใช้ชื่อหน้าเป็นชื่อไฟล์ PDF
    const pageTitle = document.title;
    const finish = () => setPrinting(false);
    document.title = filename;
    window.addEventListener("afterprint", finish);
    window.print();
    return () => {
      window.removeEventListener("afterprint", finish);
      document.title = pageTitle;
    };
  }, [printing, filename]);

  return { printing, print: useCallback(() => setPrinting(true), []) };
}
