"use client";

import Link from "next/link";
import { useEffect, useId, useState, type ReactNode } from "react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/api-error";
import { PRIVACY_POLICY_PATH } from "@/lib/legal-links";
import { HEALTH_CONSENT_REQUIRED_EVENT, HEALTH_CONSENT_URL, type HealthConsentRequest, type HealthConsentState } from "@/lib/student-privacy";
import { UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

export function HealthConsentDialog({ version, onAccept, onDecline }: {
  version: string;
  onAccept: (state: HealthConsentState) => void;
  onDecline: () => void;
}) {
  const titleId = useId();
  const detailsId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const accept = async () => {
    setSaving(true);
    setError("");
    try {
      const { data } = await api.put<HealthConsentState>(HEALTH_CONSENT_URL, { version, granted: true });
      onAccept(data);
    } catch (error) {
      setError(getApiErrorMessage(error, "บันทึกความยินยอมไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppDialogShell labelledBy={titleId} describedBy={detailsId} onEscape={saving ? undefined : onDecline} zIndexClassName="z-[10002]">
      <AppDialogHeader titleId={titleId} title="ความยินยอมใช้ข้อมูลสุขภาพ" onClose={onDecline} busy={saving} />
      <div className="space-y-3 overflow-y-auto px-5 py-4 text-sm leading-6 text-slate-700 sm:px-6">
        <div id={detailsId} className="space-y-3">
          <p>ฉันยินยอมให้ NUCare ใช้ข้อมูลสุขภาพและสุขภาพจิตเพื่อประเมิน ให้คำปรึกษา และติดตามการดูแล</p>
          <div>
            <p className="font-semibold text-slate-900">ใครเห็นผลแบบประเมินของคุณ</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>อาจารย์ที่ปรึกษาและงานพัฒนานักศึกษาเห็นผลพร้อมชื่อของคุณ และอาจติดต่อเพื่อช่วยเหลือ</li>
              <li>ผู้เชี่ยวชาญด้านสุขภาพจิตเห็นเมื่อดูแลคุณ</li>
              <li>ผู้บริหารคณะที่ได้รับสิทธิ์เปิดดูผลรายบุคคลได้ ระบบบันทึกการเปิดดูไว้</li>
            </ul>
          </div>
          <p>เมื่อใช้แชท AI ที่เปิดใช้งาน ระบบอาจส่งข้อความล่าสุดและบทสนทนาล่าสุดในห้องไปยัง KKU Gen เพื่อสร้างคำตอบ</p>
          <p>คุณปฏิเสธได้ และถอนความยินยอมได้จากโปรไฟล์ การถอนจะหยุดการเริ่มใช้งานใหม่และเก็บข้อมูลเดิมไว้ตามนโยบาย</p>
          <p>เมื่อบัญชีปิดใช้งานครบ 2 ปี ระบบจะลบบัญชีและข้อมูลสุขภาพถาวร ยกเว้นกรณีที่ยังมีการดูแลหรือนัดหมายค้างอยู่</p>
        </div>
        <Link href={PRIVACY_POLICY_PATH} target="_blank" rel="noopener noreferrer" className="font-semibold text-blue-800 underline underline-offset-4">
          อ่านประกาศความเป็นส่วนตัว
        </Link>
        <p className="text-xs text-slate-600">ฉบับ {version}</p>
        {error ? <InlineAlert>{error}</InlineAlert> : null}
      </div>
      <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-200 px-5 py-4 sm:flex-row sm:justify-center sm:px-6">
        <button type="button" className={UI_DIALOG_CANCEL} onClick={onDecline} disabled={saving} data-dialog-initial-focus>
          ไม่ยินยอม
        </button>
        <button type="button" className={UI_DIALOG_PRIMARY} onClick={() => void accept()} disabled={saving}>
          {saving ? "กำลังบันทึก…" : "ยินยอม"}
        </button>
      </div>
    </AppDialogShell>
  );
}

export function HealthConsentBoundary({ backHref, children }: { backHref: string; children: ReactNode }) {
  const [state, setState] = useState<HealthConsentState | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [declined, setDeclined] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    void api.get<HealthConsentState>(HEALTH_CONSENT_URL, { signal: abort.signal })
      .then(({ data }) => { if (!abort.signal.aborted) setState(data); })
      .catch((error) => {
        if (!abort.signal.aborted) setError(getApiErrorMessage(error, "โหลดสถานะความยินยอมไม่สำเร็จ"));
      });
    return () => abort.abort();
  }, [attempt]);

  if (state?.granted) return children;
  if (!state && !error) return <InlineLoader label="กำลังตรวจสอบความยินยอม" />;
  return (
    <section className="mx-auto max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <h1 className="text-lg font-semibold text-slate-950">ความยินยอมใช้ข้อมูลสุขภาพ</h1>
      {error ? <InlineAlert>{error}</InlineAlert> : (
        <p className="text-sm text-slate-700">คุณสามารถเลือกให้ความยินยอมก่อนเข้าใช้งาน หรือกลับไปหน้าก่อนหน้าได้</p>
      )}
      <div className="flex flex-wrap gap-3">
        <Link href={backHref} className={UI_DIALOG_CANCEL}>กลับ</Link>
        <button type="button" className={UI_DIALOG_PRIMARY} onClick={() => {
          setState(null);
          setError("");
          setDeclined(false);
          setAttempt((value) => value + 1);
        }}>{error ? "ลองใหม่" : "อ่านและให้ความยินยอม"}</button>
      </div>
      {state && !declined ? (
        <HealthConsentDialog version={state.version} onAccept={setState} onDecline={() => setDeclined(true)} />
      ) : null}
    </section>
  );
}

export function HealthConsentRequiredDialog() {
  const [request, setRequest] = useState<HealthConsentRequest | null>(null);
  useEffect(() => {
    const open = (event: Event) => setRequest((event as CustomEvent<HealthConsentRequest>).detail);
    window.addEventListener(HEALTH_CONSENT_REQUIRED_EVENT, open);
    return () => window.removeEventListener(HEALTH_CONSENT_REQUIRED_EVENT, open);
  }, []);

  if (!request) return null;
  return (
    <HealthConsentDialog version={request.version} onDecline={() => setRequest(null)} onAccept={() => {
      setRequest(null);
      request.onGranted?.();
    }} />
  );
}
