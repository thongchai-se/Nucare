"use client";

/** ข้อความถึงผู้ที่ดูแลนักศึกษาต่อหลังผู้เชี่ยวชาญจบการดูแล ใช้ทั้งตอนปิดเคสและยุติการติดตามโรงพยาบาล */
export function HandoverMessageField({ id, names, value, onChange }: {
  id: string;
  names: readonly string[];
  value: string;
  onChange: (value: string) => void;
}) {
  if (!names.length) return null;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-bold text-slate-700">ฝากถึงผู้ที่ดูแลต่อ (ไม่บังคับ)</label>
      <textarea
        id={id} rows={3} maxLength={1000} value={value} onChange={(event) => onChange(event.target.value)} aria-describedby={`${id}-hint`}
        placeholder="เช่น ดูแลการเรียนตามปกติ หากขาดเรียนต่อเนื่องให้ส่งต่อใหม่"
        className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-base outline-none focus:ring-2 focus:ring-blue-500 sm:text-sm"
      />
      <p id={`${id}-hint`} className="text-sm text-slate-600">{names.join(" และ ")} จะเห็นข้อความนี้ ไม่ควรใส่รายละเอียดการรักษา</p>
    </div>
  );
}
