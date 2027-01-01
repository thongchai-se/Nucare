import type { ReactNode } from "react";
import { CareStatusBadge } from "@/components/care-status-badge";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { VISIT_CONTACT } from "@/lib/care-entries";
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

type EntryProps = {
  /** ไม่มีสีในบันทึกการพบก่อนรวมแบบบันทึก */
  entry: Omit<FollowUpRecord, "careLevel"> & { careLevel: CareLevel | null };
  /** บันทึกส่วนตัว มีเฉพาะเมื่อผู้ดูแลเคสเปิดดูเอง */
  note?: string | null;
  /** บันทึกฉบับเต็มของการพบ */
  children?: ReactNode;
};

/** การดูแลหนึ่งครั้งในประวัติ ใช้ทั้งหน้าของผู้ดูแลและหน้าติดตามของงานพัฒนานักศึกษา */
export function FollowUpEntry({ entry, note, children }: EntryProps) {
  const nameOrYou = useNameOrYou();
  const details = [
    // การพบมีแต่สรุปสั้น อาการและประเด็นอยู่ในบันทึกฉบับเต็ม
    ["อาการ", entry.symptoms], ["ประเด็นติดตาม", entry.issue], [entry.contactType === VISIT_CONTACT ? "สรุป" : "ผลลัพธ์", entry.outcome], ["บันทึกส่วนตัว", note],
  ].filter(([, value]) => value);
  return (
    <li className="py-3 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
        {entry.careLevel ? <CareStatusBadge status={entry.careLevel} /> : null}
        <span>
          {formatThaiDate(entry.createdAt)} · {entry.contactType}
          {entry.recordedByName ? ` · ${nameOrYou(entry.recordedByName)}` : ""}
        </span>
      </div>
      {details.length ? (
        <dl className="mt-1.5 grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[7rem_minmax(0,1fr)]">
          {details.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-slate-600">{label}</dt>
              <dd className="mb-1 whitespace-pre-wrap text-slate-900 [overflow-wrap:anywhere] sm:mb-0">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {children}
    </li>
  );
}
