"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, DoorOpen, Phone } from "lucide-react";
import type { StudentCareTeamMember } from "@/lib/student-dashboard";
import { resolveAccountAvatarUrl } from "@/lib/account-avatar";
import { formatOfficeRoom } from "@/lib/office-room";
import { formatThaiPhoneDisplay, phoneTelHref } from "@/lib/phone-display";

type ConsultationTeacher = Pick<
  StudentCareTeamMember,
  "id" | "name" | "image" | "phone" | "officeRoom" | "initials" | "roleLabels" | "isAssignedAdvisor"
>;

const CARD_WIDTH_CLASS =
  "w-[min(18rem,calc(100vw-8rem))] min-w-[min(18rem,calc(100vw-8rem))] sm:w-64 sm:min-w-64 lg:w-56 lg:min-w-56";
const CAROUSEL_BUTTON = "absolute top-[42%] z-10 grid size-10 -translate-y-1/2 place-items-center rounded-full border border-slate-200 bg-white text-blue-800 shadow-sm transition-colors hover:border-blue-300 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:pointer-events-none disabled:opacity-0";

function ConsultationTeacherPortrait({
  image,
  initials,
  initialsClassName = "text-2xl",
}: {
  image?: string | null;
  initials: string;
  initialsClassName?: string;
}) {
  const [failedImage, setFailedImage] = useState<string | null>(null);

  if (image && image !== failedImage) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={resolveAccountAvatarUrl(image)}
        alt=""
        loading="lazy"
        onError={() => setFailedImage(image)}
        className="h-full w-full object-cover object-[center_35%]"
      />
    );
  }

  return (
    <div
      className={`flex h-full w-full items-center justify-center bg-gradient-to-br from-blue-100 via-slate-50 to-cyan-100 font-black text-blue-700 ${initialsClassName}`}
    >
      {initials}
    </div>
  );
}

export function ConsultationTeacherCardRow({
  teachers,
  selectedId,
  onSelect,
}: {
  teachers: ConsultationTeacher[];
  selectedId: string;
  onSelect?: (teacherId: string) => void;
}) {
  const scrollerRef = useRef<HTMLUListElement>(null);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);
  const updateScrollState = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }

    const maxScroll = scroller.scrollWidth - scroller.clientWidth;
    setCanScrollPrev(scroller.scrollLeft > 4);
    setCanScrollNext(maxScroll > 4 && scroller.scrollLeft < maxScroll - 4);
  }, []);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }

    const card = scroller.querySelector<HTMLElement>(`[data-teacher-id="${CSS.escape(selectedId)}"]`);
    const padding = Number.parseFloat(getComputedStyle(scroller).paddingInlineStart) || 0;
    scroller.scrollTo({ left: card ? card.offsetLeft - padding : 0, behavior: "instant" });
    updateScrollState();
    const resizeObserver = new ResizeObserver(updateScrollState);
    resizeObserver.observe(scroller);

    return () => resizeObserver.disconnect();
  }, [teachers, selectedId, updateScrollState]);

  const moveBy = (direction: -1 | 1) => {
    const scroller = scrollerRef.current;
    const card = scroller?.querySelector<HTMLElement>("[data-teacher-card]");
    if (!scroller || !card) {
      return;
    }

    const gap = Number.parseFloat(getComputedStyle(scroller).columnGap) || 0;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
    scroller.scrollBy({ left: direction * (card.offsetWidth + gap), behavior });
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => moveBy(-1)}
        disabled={!canScrollPrev}
        aria-label="เลื่อนไปการ์ดก่อนหน้า"
        className={`${CAROUSEL_BUTTON} left-1`}
      >
        <ChevronLeft className="h-5 w-5" />
      </button>

      <ul
        ref={scrollerRef}
        role="list"
        onScroll={updateScrollState}
        className="relative flex snap-x snap-mandatory scroll-px-1 gap-3 overflow-x-auto overscroll-x-contain rounded-xl p-1 [justify-content:safe_center] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {teachers.map((teacher) => {
          const selected = Boolean(onSelect) && teacher.id === selectedId;
          const cardClassName = `flex flex-col overflow-hidden rounded-xl border bg-white text-left ${
            selected ? "border-blue-700 ring-2 ring-blue-100" : "border-slate-200"
          }`;
          const officeRoom = formatOfficeRoom(teacher.officeRoom);
          const cardContent = (
            <>
              <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">
                <div className="h-full" aria-hidden="true">
                  <ConsultationTeacherPortrait
                    image={teacher.image}
                    initials={teacher.initials}
                    initialsClassName="text-4xl sm:text-3xl"
                  />
                </div>
                {teacher.isAssignedAdvisor ? (
                  <span className="absolute left-2 top-2 max-w-[calc(100%-4.75rem)] truncate rounded-full bg-white/95 px-2 py-1 text-[10px] font-bold text-cyan-700 shadow-sm">
                    ที่ปรึกษาของฉัน
                  </span>
                ) : null}
                {selected ? (
                  <span className="absolute right-2 top-2 rounded-full bg-blue-700 px-2 py-1 text-[10px] font-bold text-white" aria-hidden="true">
                    เลือกแล้ว
                  </span>
                ) : null}
              </div>
              <div className="space-y-1 p-3">
                <p className="line-clamp-2 min-h-10 text-sm font-bold leading-5 text-slate-900">{teacher.name}</p>
                <p className="line-clamp-2 text-xs font-medium text-slate-600">
                  {teacher.roleLabels.join(" / ") || "อาจารย์"}
                </p>
                {officeRoom ? (
                  <p className="flex items-start gap-1.5 pt-1 text-sm font-semibold leading-5 text-slate-800">
                    <DoorOpen className="mt-0.5 size-4 shrink-0 text-blue-800" aria-hidden="true" />
                    <span className="min-w-0 break-words">{officeRoom}</span>
                  </p>
                ) : null}
              </div>
            </>
          );

          const phoneHref = phoneTelHref(teacher.phone);
          return (
            <li key={teacher.id} data-teacher-card data-teacher-id={teacher.id} className={`${CARD_WIDTH_CLASS} ${cardClassName} shrink-0 snap-start`}>
              {onSelect ? (
                <button
                  type="button"
                  onClick={() => onSelect(teacher.id)}
                  aria-pressed={selected}
                  className="flex flex-1 cursor-pointer flex-col text-left transition-colors hover:bg-blue-50/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700"
                >
                  {cardContent}
                </button>
              ) : (
                <div className="flex-1">{cardContent}</div>
              )}
              {phoneHref ? (
                <a href={phoneHref} className="flex min-h-11 items-center gap-2 border-t border-slate-200 px-3 text-sm font-semibold text-blue-800 hover:bg-blue-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700" aria-label={`โทรหา ${teacher.name} ${formatThaiPhoneDisplay(teacher.phone)}`}>
                  <Phone className="size-4" aria-hidden="true" />
                  {formatThaiPhoneDisplay(teacher.phone)}
                </a>
              ) : null}
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        onClick={() => moveBy(1)}
        disabled={!canScrollNext}
        aria-label="เลื่อนไปการ์ดถัดไป"
        className={`${CAROUSEL_BUTTON} right-1`}
      >
        <ChevronRight className="h-5 w-5" />
      </button>

      {canScrollPrev || canScrollNext ? (
        <p className="mt-2 text-center text-xs font-medium text-slate-600">
          เลื่อนซ้าย–ขวาเพื่อดูรายชื่อเพิ่ม
        </p>
      ) : null}
    </div>
  );
}
