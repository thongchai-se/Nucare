/** รอโครงย่อยด้วยเมื่อรีโหลด และข้าม fallback ที่ Next.js เก็บไว้ในส่วนซ่อน */
export function hasPendingDocumentPreview(
  content: HTMLElement,
  navigationType?: PerformanceNavigationTiming["type"],
): boolean {
  const selector = navigationType === "reload" ? "[data-loading-preview]" : "[data-page-loading]";
  return Array.from(content.querySelectorAll<HTMLElement>(selector)).some((loader) => {
    for (let element: HTMLElement | null = loader; element && element !== content; element = element.parentElement) {
      if (element.hidden || element.style.display === "none") return false;
    }
    return true;
  });
}
