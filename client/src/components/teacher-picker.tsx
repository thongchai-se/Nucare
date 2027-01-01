"use client";

import { useEffect, useId, useState } from "react";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";

const SEARCH_DELAY_MS = 250;
const FIELD = "w-full rounded-xl border border-slate-300 bg-white p-3 text-base text-slate-900 outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-[#0057A8] sm:text-sm";

export type TeacherOption = { id: string; name: string; isAdvisor: boolean };

/** เลือกอาจารย์หนึ่งคนด้วยการค้นชื่อ ถ้าระบุนักศึกษา อาจารย์ที่ปรึกษาของคนนั้นขึ้นก่อน */
export function TeacherPicker({ path, studentId, legend, idleMessage, selected, disabled = false, onSelect, onError }: {
  /** เส้นทาง API ที่คืนรายชื่ออาจารย์ */
  path: string;
  studentId?: string;
  legend: string;
  /** ข้อความเมื่อยังไม่พิมพ์ค้นหาและไม่มีรายชื่อแนะนำ */
  idleMessage: string;
  selected: TeacherOption | null;
  disabled?: boolean;
  onSelect: (teacher: TeacherOption) => void;
  onError: (message: string) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [teachers, setTeachers] = useState<TeacherOption[] | null>(null);

  useEffect(() => {
    const request = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await api.get<{ teachers: TeacherOption[] }>(path, { params: { studentId, search: query.trim() }, signal: request.signal });
        if (!request.signal.aborted) setTeachers(data.teachers);
      } catch (cause) {
        if (!request.signal.aborted) onError(getApiErrorMessage(cause, "โหลดรายชื่ออาจารย์ไม่สำเร็จ กรุณาลองใหม่"));
      }
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [onError, path, query, studentId]);

  // คนที่เลือกไว้ไม่หายไปเมื่อพิมพ์ค้นหาใหม่
  const options = selected && !teachers?.some((teacher) => teacher.id === selected.id) ? [selected, ...(teachers ?? [])] : teachers ?? [];
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-sm font-semibold text-slate-700">{legend}</legend>
      <input
        type="search" aria-label="ค้นหาชื่ออาจารย์" placeholder="ค้นหาชื่ออาจารย์" value={query} maxLength={100} disabled={disabled}
        onChange={(event) => setQuery(event.target.value)} className={FIELD}
      />
      <div className="max-h-52 space-y-2 overflow-y-auto" aria-live="polite">
        {options.map((teacher) => (
          <label key={teacher.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 hover:bg-slate-50">
            <input
              type="radio" name={`${id}-teacher`} checked={selected?.id === teacher.id} disabled={disabled}
              onChange={() => onSelect(teacher)} className="size-4 shrink-0 accent-[#0057A8]"
            />
            <span className="min-w-0 text-sm">
              <span className="block font-medium text-slate-900 [overflow-wrap:anywhere]">{teacher.name}</span>
              {teacher.isAdvisor ? <span className="block text-xs text-slate-600">อาจารย์ที่ปรึกษาของนักศึกษาคนนี้</span> : null}
            </span>
          </label>
        ))}
        {teachers && !options.length ? <p className="py-2 text-sm text-slate-600">{query.trim() ? "ไม่พบอาจารย์ที่ตรงกับคำค้น" : idleMessage}</p> : null}
      </div>
    </fieldset>
  );
}
