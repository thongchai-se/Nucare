"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { formatThaiDate } from "@/lib/student-dashboard";
import { MAX_STUDY_YEAR, PROGRAM_YEARS } from "@/lib/study-year";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY } from "@/lib/ui-classes";

type PromotionPlan = { activeByYear: number[]; graduating: number; staying: number };
type PromotionPreview = { plan: PromotionPlan; lastPromotedAt: string | null };

const promotionLabel = (year: number) => {
  if (year === PROGRAM_YEARS) return `ปี ${year} จบ ระงับบัญชี`;
  return year === MAX_STUDY_YEAR ? `ปี ${year} คงเดิม` : `ปี ${year} ไปปี ${year + 1}`;
};

/** เลื่อนทุกชั้นปีพร้อมกัน แสดงจำนวนจริงก่อนยืนยันและส่งกลับไปให้เซิร์ฟเวอร์เทียบอีกครั้ง */
export function StudyYearPromotionDialog({ onClose, onDone }: {
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const titleId = useId();
  const [preview, setPreview] = useState<PromotionPreview | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setPreview((await api.get<PromotionPreview>("/api/admin/students/study-year-promotion")).data);
    } catch (cause) {
      setError(getApiErrorMessage(cause, "โหลดข้อมูลชั้นปีไม่สำเร็จ"));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    if (!preview) return;
    setSaving(true);
    setError("");
    try {
      const { data } = await api.post<{ promoted: number; graduated: number }>(
        "/api/admin/students/study-year-promotion", preview.plan,
      );
      onDone(`เลื่อนชั้นปีแล้ว ${data.promoted} คน และระงับบัญชีที่จบ ${data.graduated} คน`);
    } catch (cause) {
      setError(getApiErrorMessage(cause, "เลื่อนชั้นปีไม่สำเร็จ ลองใหม่อีกครั้ง"));
      await load();
    } finally {
      setSaving(false);
    }
  };

  const plan = preview?.plan;
  const total = plan?.activeByYear.reduce((sum, value) => sum + value, 0) ?? 0;
  const nothingToDo = !plan || total === plan.staying + (plan.activeByYear[MAX_STUDY_YEAR - 1] ?? 0);

  return (
    <AppDialogShell labelledBy={titleId} panelClassName="max-w-lg" zIndexClassName="z-[250]" onEscape={saving ? undefined : onClose}>
      <AppDialogHeader titleId={titleId} title="เลื่อนชั้นปี" subtitle="ใช้ปีละครั้งเมื่อขึ้นปีการศึกษาใหม่ ก่อนนำเข้านักศึกษาใหม่" onClose={onClose} busy={saving} />
      <div className="min-h-0 space-y-4 overflow-y-auto p-5 sm:p-6">
        {error ? <InlineAlert>{error}</InlineAlert> : null}
        {plan ? (
          <>
            {preview.lastPromotedAt ? (
              <InlineAlert tone="warning">เลื่อนครั้งล่าสุดเมื่อ {formatThaiDate(preview.lastPromotedAt)} ตรวจว่าไม่ได้เลื่อนซ้ำ</InlineAlert>
            ) : null}
            <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
              {plan.activeByYear.map((count, index) => {
                const year = index + 1;
                if (year > PROGRAM_YEARS && count === 0) return null;
                return (
                  <div key={year} className="flex items-center justify-between gap-4 px-4 py-3">
                    <dt className="font-medium text-slate-800">{promotionLabel(year)}</dt>
                    <dd className="shrink-0 font-semibold tabular-nums text-slate-950">{(year === PROGRAM_YEARS ? plan.graduating : count).toLocaleString()} คน</dd>
                  </div>
                );
              })}
            </dl>
            {plan.staying > 0 ? (
              <InlineAlert tone="info">
                ปี {PROGRAM_YEARS} อีก {plan.staying.toLocaleString()} คนจะยังใช้งานได้ เพราะมีเคสหรือนัดค้าง หรือมีบทบาทบุคลากรด้วย
              </InlineAlert>
            ) : null}
            <p className="text-sm leading-6 text-slate-600">
              บัญชีที่ระงับจะถูกลบเมื่อครบ 2 ปี นักศึกษาที่ซ้ำชั้นหรือเรียนต่อปี 5 ให้แก้ชั้นปีและเปิดบัญชีรายคนหลังเลื่อน ปี 5 ขึ้นไปที่จบแล้วให้ระงับรายคน
            </p>
          </>
        ) : error ? null : <InlineLoader label="กำลังโหลดจำนวนนักศึกษา" />}
        <div className="flex flex-col-reverse justify-center gap-3 pt-2 sm:flex-row">
          <button type="button" onClick={onClose} disabled={saving} className={UI_BUTTON_SECONDARY}>ยกเลิก</button>
          <button type="button" onClick={() => void submit()} disabled={saving || nothingToDo} className={UI_BUTTON_PRIMARY}>
            {saving ? "กำลังเลื่อนชั้นปี..." : "ยืนยันเลื่อนทุกชั้นปี"}
          </button>
        </div>
      </div>
    </AppDialogShell>
  );
}
