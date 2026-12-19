"use client";

import { useEffect, useState } from "react";

const bangkokOffsetMs = 7 * 60 * 60 * 1000;
const dayMs = 24 * 60 * 60 * 1000;
const currentDay = () => new Date(Date.now() + bangkokOffsetMs).toISOString().slice(0, 10);

/** รีเฟรชคิวนัดเมื่อวันตามเวลาไทยเปลี่ยน รวมถึงเมื่อกลับมาที่แท็บเดิม */
export function useAppointmentDay(): string {
  const [day, setDay] = useState(currentDay);

  useEffect(() => {
    let timer: number;
    const sync = () => {
      window.clearTimeout(timer);
      setDay(currentDay());
      timer = window.setTimeout(sync, dayMs - (Date.now() + bangkokOffsetMs) % dayMs);
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return day;
}
