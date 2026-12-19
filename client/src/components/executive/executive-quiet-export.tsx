"use client";

import { useState } from "react";
import { RoleToast } from "@/components/role-toast";
import { AnimatedDownloadButton } from "@/components/ui/animated-download-button";

type ExecutiveQuietExportProps = {
  onClick: () => void;
  disabled?: boolean;
};

export function ExecutiveQuietExport({
  onClick,
  disabled = false,
}: ExecutiveQuietExportProps) {
  const [error, setError] = useState(false);

  const handleDownload = () => {
    setError(false);
    try {
      onClick();
    } catch {
      setError(true);
    }
  };

  return (
    <>
      <AnimatedDownloadButton disabled={disabled} onClick={handleDownload} />
      <RoleToast open={error} tone="error" title="ดาวน์โหลดไฟล์ไม่สำเร็จ" description="ลองใหม่อีกครั้ง" onClose={() => setError(false)} />
    </>
  );
}
