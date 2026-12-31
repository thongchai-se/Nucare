import { CARE_STATUS, careStatusHint, describeFollowUpDue, type StudentCareStatus } from "@/lib/care-level";

/** สีการติดตาม มีชื่อสีกำกับเสมอ ไม่สื่อด้วยสีอย่างเดียว */
export function CareStatusBadge({ status, label = CARE_STATUS[status].label }: { status: StudentCareStatus; label?: string }) {
  const { dot } = CARE_STATUS[status];
  return (
    <span title={careStatusHint(status) ?? undefined} className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-300 bg-white px-2 py-0.5 text-xs font-semibold text-slate-800">
      <span className={`size-2.5 shrink-0 rounded-full ${dot}`} aria-hidden />
      <span><span className="sr-only">สีการติดตาม </span>{label}</span>
    </span>
  );
}

export function FollowUpDueText({ dueAt, className = "text-xs" }: { dueAt?: string | null; className?: string }) {
  const due = describeFollowUpDue(dueAt);
  return due ? (
    <span className={`${due.due ? "font-semibold text-red-700" : "text-slate-600"} ${className}`}>{due.text}</span>
  ) : null;
}
