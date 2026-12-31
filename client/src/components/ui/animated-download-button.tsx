import { Download, Loader2 } from "lucide-react";
import type { ComponentPropsWithoutRef } from "react";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY } from "@/lib/ui-classes";
import styles from "./animated-download-button.module.css";

type AnimatedDownloadButtonProps = Pick<ComponentPropsWithoutRef<"button">,
  "aria-haspopup" | "className" | "disabled" | "onClick"
> & {
  label?: string;
  busy?: boolean;
  busyLabel?: string;
  primary?: boolean;
};

export function AnimatedDownloadButton({
  label = "ดาวน์โหลด CSV",
  busy = false,
  busyLabel = "กำลังดาวน์โหลด…",
  primary = false,
  className = "",
  disabled,
  onClick,
  ...accessibility
}: AnimatedDownloadButtonProps) {
  return (
    <button
      {...accessibility}
      type="button"
      disabled={disabled}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={busy ? undefined : onClick}
      className={`${primary ? UI_BUTTON_PRIMARY : UI_BUTTON_SECONDARY} ${styles.button} min-h-11 !px-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0057A8] ${className}`}
    >
      {busy
        ? <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden />
        : <Download className={`${styles.icon} size-4 shrink-0`} aria-hidden />}
      <span className={styles.label}>
        <span aria-hidden={busy || undefined} className={busy ? "invisible" : undefined}>{label}</span>
        <span aria-hidden={!busy} className={busy ? undefined : "invisible"}>{busyLabel}</span>
      </span>
    </button>
  );
}
