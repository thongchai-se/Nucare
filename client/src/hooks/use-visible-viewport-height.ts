import { useEffect, type RefObject } from "react";

/**
 * บอก CSS ว่าจอที่มองเห็นจริงสูงเท่าไร เพราะคีย์บอร์ดมือถือบังจอโดยไม่เปลี่ยนความสูงของหน้า
 * เมื่อความสูงเปลี่ยนระหว่างพิมพ์ จะเลื่อนช่องพิมพ์มาอยู่เหนือคีย์บอร์ดด้วย
 */
export function useVisibleViewportHeight(composer: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    const target = viewport ?? window;
    const root = document.documentElement;
    const update = () => {
      // ระหว่างซูม ค่าที่วัดได้คือส่วนที่ขยายอยู่ ไม่ใช่ความสูงของหน้า
      const height = viewport && viewport.scale <= 1.01 ? viewport.height : window.innerHeight;
      root.style.setProperty("--visible-viewport-height", `${height}px`);
      if (composer.current?.contains(document.activeElement)) composer.current.scrollIntoView({ block: "end" });
    };
    update();
    target.addEventListener("resize", update);
    return () => {
      target.removeEventListener("resize", update);
      root.style.removeProperty("--visible-viewport-height");
    };
  }, [composer]);
}
