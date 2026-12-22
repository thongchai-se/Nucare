import Link from "next/link";
import { ChevronRight, CircleEllipsis } from "lucide-react";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import type { StudentHomePendingRequest } from "@/lib/student-consultation-inbox";

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0057A8]";

export function StudentPendingRequestCard({
  request,
  href = "/student/advisor",
}: {
  request: StudentHomePendingRequest | null;
  href?: string;
}) {
  if (!request) return null;

  return (
    <Link
      href={href}
      className={`mt-2.5 flex min-h-14 items-center gap-3 rounded-2xl border border-slate-200 bg-white px-3.5 py-3 transition-colors hover:border-blue-200 hover:bg-blue-50/50 motion-reduce:transition-none sm:px-4 ${focusRing}`}
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-700" aria-hidden="true">
        <CircleEllipsis className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span className="min-w-0 text-sm font-semibold text-slate-950 [overflow-wrap:anywhere]">
          {request.summaryText}
        </span>
        <span className={`${STATUS_BADGE_COMPACT} ${request.badgeClassName}`}>
          {request.statusLabel}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
    </Link>
  );
}
