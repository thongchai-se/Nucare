import { redirect } from "next/navigation";

/** หน้านำเข้าเดิม — รวมไว้ที่ /admin/import แล้ว */
export default function LegacyImportPage() {
  redirect("/admin/import");
}
