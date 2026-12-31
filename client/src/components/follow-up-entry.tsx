import { CareStatusBadge } from "@/components/care-status-badge";
import type { CareLevel } from "@/lib/care-level";
import { formatThaiDate } from "@/lib/student-dashboard";

export type FollowUpRecord = {
  id: string;
  careLevel: CareLevel;
  contactType: string;
  symptoms: string | null;
  issue: string | null;
  outcome: string | null;
  createdAt: string;
  recordedByName: string | null;
};

/** ผลการติดตามหนึ่งครั้ง note มีเฉพาะเมื่อผู้ดูแลเคสเปิดดูเอง */
export function FollowUpEntry({ entry, note }: { entry: FollowUpRecord; note?: string | null }) {
  const details = [
    ["อาการ", entry.symptoms], ["ประเด็นติดตาม", entry.issue], ["ผลลัพธ์", entry.outcome], ["บันทึกส่วนตัว", note],
  ].filter(([, value]) => value);
  return (
    <li className="py-3 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
        <CareStatusBadge status={entry.careLevel} />
        <span>
          {formatThaiDate(entry.createdAt)} · {entry.contactType}
          {entry.recordedByName ? ` · ${entry.recordedByName}` : ""}
        </span>
      </div>
      <dl className="mt-1.5 grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[7rem_minmax(0,1fr)]">
        {details.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-slate-600">{label}</dt>
            <dd className="mb-1 whitespace-pre-wrap text-slate-900 [overflow-wrap:anywhere] sm:mb-0">{value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}
