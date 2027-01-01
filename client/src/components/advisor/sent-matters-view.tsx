import type { ReactNode } from "react";
import { FILTER_CHIP_GROUP, FilterSummaryChip } from "@/components/ui/filter-summary-chip";
import { WorkspaceHeading } from "@/components/ui/workspace-heading";

export type SentKind = "referrals" | "observations";

/** เรื่องที่อาจารย์ส่งไปให้คนอื่นทำต่อ ดูความคืบหน้าได้ที่เดียว */
export function SentMattersView({ kind, counts, onKindChange, action, children }: {
  kind: SentKind;
  counts: Record<SentKind, number>;
  onKindChange: (kind: SentKind) => void;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-6">
      <WorkspaceHeading title="เรื่องที่ฉันส่งไป" description="ดูว่าใครรับเรื่องแล้ว และถึงขั้นไหน" actions={action} />
      <div className={FILTER_CHIP_GROUP} role="tablist" aria-label="ประเภทเรื่องที่ส่งไป">
        <FilterSummaryChip label="ส่งต่อให้ทีมอื่น" value={counts.referrals} selected={kind === "referrals"} onClick={() => onKindChange("referrals")} />
        <FilterSummaryChip label="แจ้งที่ปรึกษาท่านอื่น" value={counts.observations} selected={kind === "observations"} onClick={() => onKindChange("observations")} />
      </div>
      {children}
    </div>
  );
}
