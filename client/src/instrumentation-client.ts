import { handlePageExitHistory } from "@/lib/page-exit-history";

// ให้หน้าที่ขอยืนยันออกตรวจการย้อนกลับก่อนที่ Next.js จะเปลี่ยนหน้า
window.addEventListener("popstate", handlePageExitHistory);
