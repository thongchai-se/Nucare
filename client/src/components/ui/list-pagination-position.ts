/** หาแผงเลื่อนแนวตั้งของปุ่ม รวมถึงหน้าที่เลื่อนทั้งเอกสาร */
export function getPaginationScroller(button: HTMLElement): Element | null {
  const document = button.ownerDocument;
  let candidate: HTMLElement | null = null;
  for (let ancestor = button.parentElement; ancestor; ancestor = ancestor.parentElement) {
    const overflow = document.defaultView?.getComputedStyle(ancestor).overflowY;
    if (overflow === "auto" || overflow === "scroll") {
      if (ancestor.scrollHeight > ancestor.clientHeight) return ancestor;
      candidate = ancestor;
    }
  }
  const root = document.scrollingElement;
  return root && root.scrollHeight > root.clientHeight ? root : candidate ?? root;
}

/** รักษาตำแหน่งปุ่มภายในระยะเลื่อนที่มี ให้ตัวแบ่งหน้าอยู่ต่อจากรายการ */
export function restorePaginationPosition(
  button: HTMLElement,
  scroller: Element | null,
  previousTop: number,
): void {
  if (!scroller) return;
  const delta = button.getBoundingClientRect().top - previousTop;
  if (Math.abs(delta) < 1) return;

  scroller.scrollTo({ top: scroller.scrollTop + delta, behavior: "instant" });
}
