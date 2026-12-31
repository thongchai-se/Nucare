"use client";

import { useEffect, useRef, useState } from "react";
import api from "@/lib/axios";

type RosterResponse<T> = {
  users: T[];
  total: number;
  page: number;
  yearCounts: Array<{ studyYear: number | null; count: number }>;
};

export type RosterFilters = { directory: "students" | "staff"; search: string; status: string; year?: string; role?: string };

/** ตัวกรองชุดเดียวกันสำหรับตารางและไฟล์ที่ดาวน์โหลด */
export function rosterFilterParams(filters: RosterFilters): URLSearchParams {
  const params = new URLSearchParams({ directory: filters.directory });
  const search = filters.search.trim().slice(0, 120);
  if (search) params.set("search", search);
  if (filters.status !== "ALL") params.set("status", filters.status);
  if (filters.year && filters.year !== "ALL") params.set("year", filters.year);
  if (filters.role && filters.role !== "ALL") params.set("role", filters.role);
  return params;
}

/** โหลดเฉพาะหน้าที่เปิด ยกเลิกคำขอเก่าเมื่อเปลี่ยนหน้าหรือตัวกรอง */
export function useAdminRoster<T>(
  enabled: boolean,
  filters: RosterFilters,
  page: number,
  pageSize: number,
) {
  const [revision, setRevision] = useState(0);
  const lastRequestedSearch = useRef("");
  const search = filters.search.trim().slice(0, 120);
  const params = rosterFilterParams(filters);
  params.set("pageSize", String(pageSize));
  const scope = params.toString();
  params.set("page", String(page));
  const query = params.toString();
  const key = `${query}:${revision}`;
  const [result, setResult] = useState<{ key: string; scope: string; data?: RosterResponse<T>; failed?: boolean }>({ key: "", scope: "" });

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const load = async () => {
      lastRequestedSearch.current = search;
      try {
        const response = await api.get<RosterResponse<T>>(`/api/admin/roster?${query}`, { signal: controller.signal });
        if (!controller.signal.aborted) setResult({ key, scope, data: response.data });
      } catch {
        if (!controller.signal.aborted) setResult((previous) => ({ ...previous, key, failed: true }));
      }
    };
    const timer = lastRequestedSearch.current !== search ? window.setTimeout(load, 300) : undefined;
    if (timer === undefined) void load();
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, key, query, scope, search]);

  const current = enabled && result.key === key;
  const error = current && result.failed ? "โหลดทะเบียนไม่สำเร็จ" : "";
  const data = enabled && !result.failed && result.scope === scope ? result.data : undefined;
  const total = data?.total ?? 0;
  const visiblePage = data?.page ?? page;
  const users = data?.users ?? [];
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const startIndex = total === 0 ? 0 : (visiblePage - 1) * pageSize;

  return {
    users, total, visiblePage, totalPages, startIndex,
    endIndex: startIndex + users.length,
    yearCounts: enabled ? result.data?.yearCounts ?? [] : [],
    loading: enabled && !current,
    hasRequestedPage: Boolean(data && data.page === page),
    error,
    refresh: () => setRevision((value) => value + 1),
  };
}
