"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { UI_ACTION_PRIMARY_COMPACT } from "@/lib/ui-classes";

/** ปุ่มที่นักศึกษากดว่าทำขั้นตอนของตนแล้ว ถามยืนยันก่อน ใช้ร่วมกันทั้งแผนดูแลและแผนการเรียน */
export function FinishStepButton<T>({ title, url, onDone }: { title: string; url: string; onDone: (data: T) => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const finish = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post<T>(url);
      setAsking(false);
      onDone(data);
    } catch (cause) {
      setError(getApiErrorMessage(cause, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" aria-label={`ทำเสร็จแล้ว ${title}`} onClick={() => { setError(""); setAsking(true); }} className={`${UI_ACTION_PRIMARY_COMPACT} shrink-0 self-center`}>
        ทำเสร็จแล้ว
      </button>
      <ConfirmDialog
        open={asking} loading={busy} tone="primary" title="ทำข้อนี้เสร็จแล้วใช่ไหม" description={title} confirmLabel="เสร็จแล้ว" cancelLabel="ยังไม่เสร็จ"
        onCancel={() => setAsking(false)} onConfirm={() => void finish()}
      >
        {error ? <InlineAlert>{error}</InlineAlert> : null}
      </ConfirmDialog>
    </>
  );
}
