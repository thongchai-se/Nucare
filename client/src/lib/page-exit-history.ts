let activeGuard: ((event: PopStateEvent) => void) | undefined;

/** ส่งเหตุการณ์ย้อนหรือไปข้างหน้าให้หน้าที่เปิดการยืนยันออก */
export function handlePageExitHistory(event: PopStateEvent) {
  activeGuard?.(event);
}

/** ผูกการยืนยันออกกับหน้าที่กำลังใช้งานและถอดเมื่อเลิกใช้งาน */
export function registerPageExitHistory(guard: (event: PopStateEvent) => void) {
  activeGuard = guard;
  return () => {
    if (activeGuard === guard) activeGuard = undefined;
  };
}
