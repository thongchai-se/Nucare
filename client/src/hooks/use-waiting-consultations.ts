"use client";

import { useCallback, useState } from "react";
import { useConsultationPolling } from "@/hooks/use-consultation-polling";
import api from "@/lib/axios";
import { CONSULTATION_SIDES, type ConsultationSide } from "@/lib/staff-consultation";

const REFRESH_MS = 60_000;

/** จำนวนเรื่องระหว่างอาจารย์กับงานพัฒนานักศึกษาที่รอเราตอบ ตรวจซ้ำทุกนาทีเฉพาะแท็บที่เปิดอยู่ */
export function useWaitingConsultations(side: ConsultationSide, enabled: boolean): [number, (waiting: number) => void] {
  const [waiting, setWaiting] = useState(0);
  const load = useCallback(async (signal: AbortSignal) => {
    const { data } = await api.get<{ waiting: number }>(`${CONSULTATION_SIDES[side].path}/summary`, { signal });
    if (!signal.aborted) setWaiting(data.waiting);
    return true;
  }, [side]);
  useConsultationPolling(load, enabled ? REFRESH_MS : null, true);
  return [waiting, setWaiting];
}
