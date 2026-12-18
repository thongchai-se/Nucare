"use client";

import { useEffect, useState } from "react";
import { isAxiosError } from "axios";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RoleToast } from "@/components/role-toast";
import { HealthConsentDialog } from "@/components/student/health-consent";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { formatThaiDate } from "@/lib/student-dashboard";
import { HEALTH_CONSENT_URL, type HealthConsentState } from "@/lib/student-privacy";
import { UI_DIALOG_CANCEL } from "@/lib/ui-classes";

export function StudentPrivacyPanel() {
  const [consent, setConsent] = useState<HealthConsentState | null>(null);
  const [dialog, setDialog] = useState<"grant" | "withdraw" | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void api.get<HealthConsentState>(HEALTH_CONSENT_URL, { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      setConsent(data);
    }).catch((error) => {
      if (controller.signal.aborted) return;
      setLoadFailed(true);
      setError(getApiErrorMessage(error, "โหลดข้อมูลความเป็นส่วนตัวไม่สำเร็จ"));
    });
    return () => controller.abort();
  }, [attempt]);

  const withdraw = async () => {
    if (!consent) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await api.put<HealthConsentState>(HEALTH_CONSENT_URL, { version: consent.version, granted: false });
      setConsent(data);
      setNotice("ถอนความยินยอมแล้ว");
    } catch (error) {
      setError(getApiErrorMessage(error, "ถอนความยินยอมไม่สำเร็จ"));
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };

  const download = async () => {
    setDownloading(true);
    setError("");
    try {
      const { data } = await api.get<Blob>("/api/student/me/data-export", { responseType: "blob" });
      const url = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = url;
      link.download = "nucare-personal-data.json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      setNotice("ดาวน์โหลดไฟล์ข้อมูลแล้ว");
    } catch (error) {
      setError(isAxiosError(error) && error.response?.status === 429
        ? "ดาวน์โหลดข้อมูลบ่อยเกินไป กรุณาลองใหม่ภายหลัง" : "ดาวน์โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setDownloading(false);
    }
  };

  const closeForm = () => {
    if (!busy) setDialog(null);
  };

  return (
    <section aria-labelledby="student-privacy-heading" className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <h2 id="student-privacy-heading" className="font-display text-xl font-medium text-slate-950 sm:text-[1.7rem]">ข้อมูลส่วนบุคคลและความยินยอม</h2>
      {error ? <InlineAlert>{error}</InlineAlert> : null}
      {loadFailed ? <button type="button" className={UI_DIALOG_CANCEL} onClick={() => {
        setLoadFailed(false);
        setError("");
        setAttempt((value) => value + 1);
      }}>ลองใหม่</button> : null}
      {!consent && !loadFailed ? <InlineLoader label="กำลังโหลดสถานะความยินยอม" /> : null}
      {consent ? (
        <div className="grid gap-3 border-b border-slate-200 pb-4 sm:grid-cols-[1fr_auto] sm:items-center">
          <div>
            <h3 className="font-semibold text-slate-950">การใช้ข้อมูลสุขภาพ</h3>
            <p className="mt-1 text-sm text-slate-700">
              {consent.granted ? "ให้ความยินยอมแล้ว" : consent.latest?.granted ? "ต้องให้ความยินยอมฉบับใหม่" : consent.latest ? "ถอนความยินยอมแล้ว" : "ยังไม่ได้ให้ความยินยอม"}
              {consent.latest ? ` • ${formatThaiDate(consent.latest.createdAt)}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {consent.latest?.granted ? <button type="button" className={UI_DIALOG_CANCEL}
              onClick={() => { setError(""); setDialog("withdraw"); }}>ถอนความยินยอม</button> : null}
            {!consent.granted ? <button type="button" className={UI_DIALOG_CANCEL}
              onClick={() => { setError(""); setDialog("grant"); }}>อ่านและให้ความยินยอม</button> : null}
          </div>
        </div>
      ) : null}

      <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
        <button type="button" className={UI_DIALOG_CANCEL} disabled={downloading} onClick={() => void download()}>
          {downloading ? "กำลังดาวน์โหลด…" : "ดาวน์โหลดข้อมูลของฉัน (JSON)"}
        </button>
      </div>
      {dialog === "grant" && consent ? <HealthConsentDialog version={consent.version} onDecline={closeForm} onAccept={(state) => {
        setConsent(state);
        setDialog(null);
        setNotice("บันทึกความยินยอมแล้ว");
      }} /> : null}
      <ConfirmDialog open={dialog === "withdraw"} title="ถอนความยินยอมใช้ข้อมูลสุขภาพ"
        description="คุณจะเริ่มแบบประเมิน แชท AI หรือส่งคำขอปรึกษาใหม่ไม่ได้จนกว่าจะให้ความยินยอมอีกครั้ง ข้อมูลเดิมยังอยู่ตามนโยบายของคณะ"
        confirmLabel="ถอนความยินยอม" focusCancel loading={busy} onCancel={closeForm} onConfirm={() => void withdraw()}
      />
      <RoleToast open={!!notice} title={notice} onClose={() => setNotice("")} />
    </section>
  );
}
