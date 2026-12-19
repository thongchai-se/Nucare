const preferenceKey = "nucare:staff-sidebar-collapsed";
const listeners = new Set<() => void>();
let unsavedCollapsed: boolean | undefined;

/** อ่านค่าพับล่าสุดก่อนวาดแถบเมนูบนหน้าที่เพิ่งเปิด */
export function getStaffSidebarCollapsed(): boolean {
  if (unsavedCollapsed !== undefined) return unsavedCollapsed;
  try {
    return window.localStorage.getItem(preferenceKey) === "true";
  } catch {
    return false;
  }
}

/** ติดตามการเปลี่ยนค่าจากแท็บปัจจุบันและแท็บอื่นที่เปิดอยู่ */
export function subscribeStaffSidebar(listener: () => void): () => void {
  function onStorage(event: StorageEvent) {
    if (event.key === preferenceKey || event.key === null) listener();
  }

  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** บันทึกค่าพับและใช้หน่วยความจำต่อเมื่อเบราว์เซอร์จำกัดพื้นที่จัดเก็บ */
export function setStaffSidebarCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(preferenceKey, String(collapsed));
    unsavedCollapsed = undefined;
  } catch {
    unsavedCollapsed = collapsed;
  }
  for (const listener of listeners) listener();
}
