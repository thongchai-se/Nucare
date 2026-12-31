"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ReferralUpdates } from "@/components/referral-updates";
import { ScreeningReviewQueue } from "@/components/screening-review/screening-review-queue";
import { FilterSummaryChip } from "@/components/ui/filter-summary-chip";
import api from "@/lib/axios";
import type { StudentCareStatus } from "@/lib/care-level";
import { CASE_STAGES, monitorStageCounts, type CaseStage } from "@/lib/case-stages";
import { UI_PAGE_DESCRIPTION, UI_PAGE_TITLE } from "@/lib/ui-classes";
import { CareMonitorView, MONITOR_PATH, type MonitorScope } from "./care-monitor-view";

const STAGE_META: Record<CaseStage, { label: string; hint: string }> = {
  contact: { label: "ต้องติดต่อ", hint: "ติดต่อนักศึกษาแล้วบันทึกไว้ ถ้าต้องดูแลต่อให้สร้างส่งต่อ" },
  accept: { label: "รอรับเคส", hint: "อ่านเรื่องแล้วกดรับเคสที่คุณดูแล เบอร์ติดต่อจะแสดงหลังรับ" },
  active: { label: "กำลังติดตาม", hint: "อาการ ประเด็น ผู้ดูแล และผลลัพธ์ล่าสุดของแต่ละเคส" },
  closed: { label: "ปิดแล้ว", hint: "เคสที่ปิดแล้ว (สีฟ้า)" },
};

/** หน้าติดตามเคสหน้าเดียว แบ่งตามขั้นของงาน แทนหน้าผลที่ควรทบทวน เคสส่งต่อ และติดตามเคสเดิม */
export function CaseStagesView({ stage, contactCount, pendingCount, revision, onStageChange, onReviewsChanged, onCaseOpened, onOpenCase, children }: {
  stage: CaseStage;
  contactCount: number;
  pendingCount: number;
  /** เพิ่มค่าเมื่อเคสเปลี่ยน ให้รายการและจำนวนโหลดใหม่ */
  revision: number;
  onStageChange: (stage: CaseStage) => void;
  onReviewsChanged: () => void;
  onCaseOpened: () => void;
  /** คืน true เมื่อหน้าหลักเปิดหน้าต่างเคสให้แล้ว */
  onOpenCase: (caseId: string) => boolean;
  /** รายการของขั้นรอรับเคส */
  children: ReactNode;
}) {
  const [scope, setScope] = useState<MonitorScope>("all");
  const [careCounts, setCareCounts] = useState<Record<StudentCareStatus, number> | null>(null);

  useEffect(() => {
    const request = new AbortController();
    api.get<{ counts: Record<StudentCareStatus, number> }>(MONITOR_PATH, { params: { care: "BLUE", scope }, signal: request.signal })
      .then(({ data }) => { if (!request.signal.aborted) setCareCounts(data.counts); })
      // รายการของขั้นนั้นแจ้งข้อผิดพลาดเอง ตัวเลขบนแท็บจึงคงค่าเดิมไว้
      .catch(() => undefined);
    return () => request.abort();
  }, [revision, scope]);

  const counts: Record<CaseStage, number> = { contact: contactCount, accept: pendingCount, ...monitorStageCounts(careCounts) };

  return (
    <div className="space-y-5">
      <div>
        <h1 className={UI_PAGE_TITLE}>ติดตามเคส</h1>
        <p className={UI_PAGE_DESCRIPTION}>{STAGE_META[stage].hint}</p>
      </div>
      <div role="tablist" aria-label="ขั้นของการติดตาม" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {CASE_STAGES.map((item) => (
          <FilterSummaryChip key={item} hideIcon label={STAGE_META[item].label} value={counts[item]}
            selected={stage === item} onClick={() => onStageChange(item)} />
        ))}
      </div>

      {stage === "contact" ? (
        <div className="space-y-5">
          <ReferralUpdates viewer="staff" onCaseOpened={onCaseOpened} />
          <ScreeningReviewQueue basePath="/api/student-development/screening-reviews" viewer="staff" showAdvisorName onChanged={onReviewsChanged} />
        </div>
      ) : stage === "accept" ? children : (
        <CareMonitorView key={stage} closed={stage === "closed"} scope={scope} onScopeChange={setScope} revision={revision} onOpenCase={onOpenCase} />
      )}
    </div>
  );
}
