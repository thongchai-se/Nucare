import { useCallback, useEffect, useRef, useState } from "react";
import type { ScreeningReviewItem } from "@/components/screening-review/screening-review-queue";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";

export const ADVISOR_REVIEWS_PATH = "/api/advisor/screening-reviews";

/** ผลประเมินของนักศึกษาในที่ปรึกษาพร้อมสถานะการติดตาม reviews เป็น null จนกว่าจะโหลดครั้งแรก */
export function useAdvisorReviews(version: number) {
  const [reviews, setReviews] = useState<ScreeningReviewItem[] | null>(null);
  const [error, setError] = useState("");
  const latest = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    latest.current?.abort();
    const request = new AbortController();
    latest.current = request;
    setError("");
    try {
      const { data } = await api.get<{ items: ScreeningReviewItem[] }>(ADVISOR_REVIEWS_PATH, { params: { status: "OPEN" }, signal: request.signal });
      if (!request.signal.aborted) setReviews(data.items);
    } catch (loadError) {
      if (!request.signal.aborted) setError(getApiErrorMessage(loadError, "โหลดผลประเมินไม่สำเร็จ"));
    }
  }, []);

  useEffect(() => {
    void load();
    return () => latest.current?.abort();
  }, [load, version]);

  return { reviews, error, load };
}
