import { facultyBrandNavy, facultyBrandOrange, facultyEnglishBanner, facultyName, universityName } from "@/lib/brand";

/** ชื่อระบบพร้อมชื่อคณะแบบจัดกึ่งกลาง ใช้กับหน้าโหลดและหน้าแจ้งข้อผิดพลาด ไม่พึ่ง context หรือ API */
export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`flex flex-col items-center text-center ${compact ? "gap-2" : "gap-2.5 sm:gap-3"}`}>
      <span className={`font-display font-medium leading-none tracking-tight text-[#112f55] ${compact ? "text-4xl sm:text-5xl" : "text-[clamp(2.25rem,7vw,4rem)]"}`}>
        Nu<span style={{ color: facultyBrandNavy }}>care</span>
      </span>
      <div className={compact ? "space-y-1" : "space-y-1.5"}>
        <p className={`font-display font-bold leading-snug ${compact ? "text-base sm:text-lg" : "text-[19px] sm:text-[22px]"}`}>
          <span className="inline-block" style={{ color: facultyBrandNavy }}>{facultyName}</span>{" "}
          <span className="inline-block" style={{ color: facultyBrandOrange }}>{universityName}</span>
        </p>
        <p lang="en" className="text-[11px] font-semibold tracking-wide text-slate-600 sm:text-xs">
          {facultyEnglishBanner}
        </p>
      </div>
    </div>
  );
}
