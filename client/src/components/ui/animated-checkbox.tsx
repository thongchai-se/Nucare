/* From Uiverse.io by SelfMadeSystem - https://uiverse.io/SelfMadeSystem/green-bobcat-29
   MIT License, Copyright (c) SelfMadeSystem (SelfMadeSystem) */
import type { ComponentPropsWithoutRef } from "react";
import styles from "./animated-checkbox.module.css";

/** ใช้ช่องเลือกจริงเพื่อรองรับป้ายกำกับ คีย์บอร์ด และการส่งฟอร์ม */
export function AnimatedCheckbox({ className = "", ...props }: Omit<ComponentPropsWithoutRef<"input">, "type">) {
  return (
    <span className={styles.control}>
      <input {...props} type="checkbox" className={`${styles.input} ${className}`} />
      <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" className={styles.mark}>
        <path className={styles.path} pathLength="575.0541381835938"
          d="M 0 16 V 56 A 8 8 90 0 0 8 64 H 56 A 8 8 90 0 0 64 56 V 8 A 8 8 90 0 0 56 0 H 8 A 8 8 90 0 0 0 8 V 16 L 32 48 L 64 16 V 8 A 8 8 90 0 0 56 0 H 8 A 8 8 90 0 0 0 8 V 56 A 8 8 90 0 0 8 64 H 56 A 8 8 90 0 0 64 56 V 16" />
      </svg>
    </span>
  );
}
