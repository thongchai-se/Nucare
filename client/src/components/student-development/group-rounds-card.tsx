"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_CARD } from "@/lib/ui-classes";

type Risk = "NORMAL" | "MEDIUM" | "HIGH";
type Protocol = { enabled: boolean; days: Record<Risk, number>; counts: Record<Risk | "LEARNING", number>; assigned?: number };

const endpoint = "/api/student-development/group-protocol";
/** รอบที่เลือกได้ ต้องตรงกับ GROUP_ROUND_DAYS ใน server/src/lib/group-protocol.ts */
const GROUPS: ReadonlyArray<{ key: Risk; label: string; dot: string; care: string; rounds: ReadonlyArray<[days: number, label: string]> }> = [
  { key: "NORMAL", label: "กลุ่มปกติ", dot: "bg-emerald-600", care: "กิจกรรมส่งเสริมสุขภาพใจ",
    rounds: [[90, "ทุก 3 เดือน"], [180, "ปีละ 2 ครั้ง"], [365, "ปีละครั้ง"]] },
  { key: "MEDIUM", label: "กลุ่มเสี่ยง (เสี่ยงปานกลาง)", dot: "bg-yellow-400", care: "พบอาจารย์ที่ปรึกษา",
    rounds: [[14, "ทุก 2 สัปดาห์"], [30, "ทุก 1 เดือน"], [60, "ทุก 2 เดือน"]] },
  { key: "HIGH", label: "กลุ่มป่วย (เสี่ยงสูง)", dot: "bg-red-600", care: "พบผู้เชี่ยวชาญ ผู้ดูแลติดตามทุกสัปดาห์",
    rounds: [[7, "ทุกสัปดาห์"], [14, "ทุก 2 สัปดาห์"], [30, "ทุก 1 เดือน"]] },
];

/** รอบประเมินซ้ำและการดูแลของแต่ละกลุ่ม เจ้าหน้าที่เปิดใช้เองเมื่อพร้อมส่งให้นักศึกษา */
export function GroupRoundsCard() {
  const { pushToast } = useDashboardToast();
  const [protocol, setProtocol] = useState<Protocol>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const load = useCallback((signal?: AbortSignal) => {
    setError("");
    return api.get<Protocol>(endpoint, { signal }).then(({ data }) => setProtocol(data)).catch((loadError: unknown) => {
      if (!signal?.aborted) setError(getApiErrorMessage(loadError, "โหลดรอบประเมินตามกลุ่มไม่สำเร็จ"));
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const save = async (next: Pick<Protocol, "enabled" | "days">) => {
    setSaving(true);
    setError("");
    try {
      const { data } = await api.put<Protocol>(endpoint, { enabled: next.enabled, days: next.days });
      setProtocol(data);
      pushToast({
        title: next.enabled ? "บันทึกรอบประเมินแล้ว" : "หยุดส่งตามกลุ่มแล้ว",
        description: data.assigned ? `ส่ง GHQ-28 ให้ ${data.assigned.toLocaleString("th-TH")} คนที่ถึงรอบ` : undefined,
      });
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกรอบประเมินไม่สำเร็จ กรุณาลองอีกครั้ง"));
    } finally {
      setSaving(false);
      setConfirming(false);
    }
  };

  return (
    <section aria-labelledby="group-rounds-heading" className={`${UI_CARD} p-4 sm:p-5`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 id="group-rounds-heading" className="text-lg font-semibold text-slate-950">รอบประเมินตามกลุ่ม</h2>
          <p className="mt-1 max-w-prose text-sm leading-6 text-slate-700">
            {protocol?.enabled ? "เปิดใช้อยู่ ระบบส่ง GHQ-28 ให้นักศึกษาเมื่อครบรอบของกลุ่ม" : "ยังไม่เปิดใช้ เปิดแล้วระบบจะส่ง GHQ-28 ให้นักศึกษาเมื่อครบรอบของกลุ่ม"}
          </p>
        </div>
        {protocol ? (
          <button type="button" disabled={saving} className={`${protocol.enabled ? UI_BUTTON_SECONDARY : UI_BUTTON_PRIMARY} min-h-11 shrink-0`}
            onClick={() => (protocol.enabled ? void save({ ...protocol, enabled: false }) : setConfirming(true))}>
            {saving ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : null}
            {protocol.enabled ? "หยุดส่ง" : "เปิดใช้"}
          </button>
        ) : null}
      </div>
      {error ? (
        <InlineAlert className="mt-4">{error}{protocol ? null : <> <button type="button" className="font-semibold underline" onClick={() => void load()}>ลองใหม่</button></>}</InlineAlert>
      ) : null}
      {protocol ? (
        <ul className="mt-4 divide-y divide-slate-200 border-t border-slate-200">
          {GROUPS.map(({ key, label, dot, care, rounds }) => (
            <li key={key} className="grid gap-x-6 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_11rem] sm:items-center">
              <div className="flex items-start gap-2.5">
                <span aria-hidden="true" className={`mt-1.5 size-2.5 shrink-0 rounded-full ${dot}`} />
                <p className="font-semibold text-slate-900">{label}<span className="block text-sm font-normal tabular-nums text-slate-700">{protocol.counts[key].toLocaleString()} คน</span></p>
              </div>
              <p className="text-sm leading-6 text-slate-700 max-sm:pl-5">{care}</p>
              <select aria-label={`รอบประเมินของ${label}`} value={protocol.days[key]} disabled={saving}
                onChange={(event) => void save({ enabled: protocol.enabled, days: { ...protocol.days, [key]: Number(event.target.value) } })}
                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 max-sm:ml-5 max-sm:w-auto">
                {rounds.map(([days, text]) => <option key={days} value={days}>{text}</option>)}
              </select>
            </li>
          ))}
          <li className="grid gap-x-6 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_11rem] sm:items-center">
            <div className="flex items-start gap-2.5">
              <span aria-hidden="true" className="mt-1.5 size-2.5 shrink-0 rounded-full bg-violet-600" />
              <p className="font-semibold text-slate-900">กลุ่มปัญหาการเรียนหรือฝึกปฏิบัติ<span className="block text-sm font-normal tabular-nums text-slate-700">{protocol.counts.LEARNING.toLocaleString()} คน</span></p>
            </div>
            <p className="text-sm leading-6 text-slate-700 max-sm:pl-5">ประสานอาจารย์ผู้สอนหรืออาจารย์นิเทศ</p>
            <p className="text-sm text-slate-700 max-sm:pl-5">ตามเรื่องที่แจ้ง</p>
          </li>
        </ul>
      ) : error ? null : <div className="mt-4"><InlineLoader label="กำลังโหลดรอบประเมินตามกลุ่ม" /></div>}
      <ConfirmDialog
        open={confirming}
        tone="primary"
        title="เปิดใช้รอบประเมินตามกลุ่มหรือไม่?"
        description="นักศึกษาที่ครบรอบแล้วจะได้รับ GHQ-28 ทันที เคสกลุ่มป่วยที่ผู้ดูแลยังไม่เลือกสีจะเริ่มนับรอบติดตาม 7 วัน"
        confirmLabel="เปิดใช้"
        loading={saving}
        onCancel={() => setConfirming(false)}
        onConfirm={() => { if (protocol) void save({ ...protocol, enabled: true }); }}
      />
    </section>
  );
}
