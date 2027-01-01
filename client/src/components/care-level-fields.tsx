import { CARE_LEVELS, CARE_STATUS, type CareLevel } from "@/lib/care-level";

export const CARE_CHOICE = "flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-4 py-2.5 text-sm hover:bg-slate-50 has-[:checked]:border-[#0057A8] has-[:checked]:bg-blue-50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50";
export const CARE_RADIO = "size-4 shrink-0 accent-[#0057A8]";
export const CARE_LEGEND = "mb-2 text-sm font-bold text-slate-700";
export const CARE_TEXTAREA = "mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-base outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 sm:text-sm";

export type CareRound = { level: CareLevel | null; days: number | null };

/** เลือกสีและรอบติดตามถัดไป ใช้ในทุกแบบบันทึกการดูแล */
export function CareLevelFields({ name, value, current, unreached = false, onChange }: {
  /** ทำให้กลุ่มตัวเลือกไม่ปนกับฟอร์มอื่น */
  name: string;
  value: CareRound;
  /** สีและรอบเดิมของเคส เลือกสีเดิมแล้วคืนรอบเดิมให้ */
  current: CareRound;
  /** ยังไม่ได้พบหรือคุยกัน จึงเลือกสีเขียวไม่ได้ */
  unreached?: boolean;
  onChange: (value: CareRound) => void;
}) {
  const rounds = CARE_LEVELS.find(({ level }) => level === value.level)?.rounds ?? [];
  return (
    <>
      <fieldset>
        <legend className={CARE_LEGEND}>สีการติดตาม</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {CARE_LEVELS.map(({ level, hint, rounds: [shortest] }) => (
            <label key={level} className={CARE_CHOICE}>
              <input
                type="radio" name={`${name}-level`} checked={value.level === level} className={CARE_RADIO}
                disabled={level === "GREEN" && unreached}
                // เริ่มที่รอบสั้นสุดของสี ผู้ดูแลขยายเองได้
                onChange={() => onChange({ level, days: level === current.level ? current.days : shortest?.days ?? null })}
              />
              <span className={`size-3 shrink-0 rounded-full ${CARE_STATUS[level].dot}`} aria-hidden />
              <span>
                <span className="block font-semibold text-slate-900">{CARE_STATUS[level].label}</span>
                <span className="block text-xs text-slate-600">{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {rounds.length > 1 ? (
        <fieldset>
          <legend className={CARE_LEGEND}>ติดตามอีกครั้งใน</legend>
          <div className="grid grid-cols-2 gap-2">
            {rounds.map(({ days, label }) => (
              <label key={days} className={CARE_CHOICE}>
                <input type="radio" name={`${name}-round`} checked={value.days === days} onChange={() => onChange({ level: value.level, days })} className={CARE_RADIO} />
                <span className="font-semibold text-slate-900">{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {value.level === "GREEN" ? <p className="text-sm text-slate-700">ระบบจะไม่เตือนตามรอบ หากไม่ต้องดูแลต่อให้ปิดเคส</p> : null}
    </>
  );
}
