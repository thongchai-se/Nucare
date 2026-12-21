"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePublicSiteMedia } from "@/hooks/use-public-site-media";
import { SkeletonBlock, SkeletonRegion } from "@/components/ui/page-loader";
import {
  studentDevelopmentBoard,
  type StudentDevBoardItem,
} from "@/lib/student-development-board";
import { resolveMediaHref } from "@/lib/media-href";
import styles from "./student-dev-carousel.module.css";

function SlideImage({ slide, decorative = false }: { slide: StudentDevBoardItem; decorative?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- รูปจาก /api/uploads ที่แอดมินจัดการ
    <img src={slide.imageSrc} alt={decorative ? "" : slide.imageAlt} className="absolute inset-0 h-full w-full bg-[#112f55] object-contain" />
  );
}

function slidesFromBoard(): StudentDevBoardItem[] {
  const board = studentDevelopmentBoard;
  return [board.featured, ...board.items].filter((item) => item.imageSrc);
}

function StudentDevCarouselSkeleton() {
  return (
    <SkeletonRegion label="กำลังโหลดประชาสัมพันธ์">
      <SkeletonBlock className="aspect-video rounded-2xl lg:aspect-[21/9]" />
    </SkeletonRegion>
  );
}

/** คารูเซลประชาสัมพันธ์ — แสดงเฉพาะภาพ กดตามลิงก์ที่กองพัฒตั้งไว้ เลื่อนอัตโนมัติเมื่อมีหลายภาพ */
export function StudentDevCarousel() {
  const { items, isLoading } = usePublicSiteMedia("STUDENT_ACTIVITY");
  const [index, setIndex] = useState(0);
  const [request, setRequest] = useState({ index: 0, backward: false });
  const [previous, setPrevious] = useState<{ slide: StudentDevBoardItem; backward: boolean } | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  const slides = useMemo<StudentDevBoardItem[]>(() => {
    if (isLoading) {
      return [];
    }
    if (items.length > 0) {
      return items.filter((item) => item.imageUrl).map((item) => ({
        id: item.id,
        title: item.title,
        summary: item.summary || item.title,
        imageSrc: item.imageUrl,
        imageAlt: item.altText || item.title,
        href: item.href || undefined,
        ctaLabel: item.ctaLabel || undefined,
        tag: item.tag || undefined,
      }));
    }
    return slidesFromBoard();
  }, [isLoading, items]);

  useEffect(() => {
    setIndex(0);
    setRequest({ index: 0, backward: false });
    setPrevious(null);
  }, [slides]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (slides.length <= 1 || hovered || focused || reduceMotion || previous || request.index !== index) {
      return;
    }
    const timer = window.setTimeout(() => {
      setRequest({ index: (index + 1) % slides.length, backward: false });
    }, 5200);
    return () => window.clearTimeout(timer);
  }, [focused, hovered, index, previous, reduceMotion, request.index, slides.length]);

  useEffect(() => {
    const next = slides[request.index];
    if (!next || index === request.index || previous) return;

    let cancelled = false;
    const reveal = () => {
      if (cancelled) return;
      const current = slides[index];
      if (current && !reduceMotion) {
        setPrevious({ slide: current, backward: request.backward });
      }
      setIndex(request.index);
    };

    // เก็บภาพเดิมไว้จนกว่าภาพเป้าหมายจะพร้อม และทิ้งผลโหลดของปุ่มที่กดก่อนหน้า
    const image = new window.Image();
    image.src = next.imageSrc;
    void image.decode().then(reveal, reveal);
    return () => { cancelled = true; };
  }, [index, previous, reduceMotion, request, slides]);

  if (isLoading) {
    return <StudentDevCarouselSkeleton />;
  }

  const slide = slides[index] ?? slides[0];
  if (!slide) {
    return null;
  }

  const link = resolveMediaHref(slide.href);
  const linkLabel = slide.imageAlt || slide.title || "เปิดลิงก์ประชาสัมพันธ์";
  const linkClass = "absolute inset-0 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-blue-500";

  return (
    <section
      aria-roledescription="carousel"
      aria-labelledby="student-news"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
    >
      <h2 id="student-news" className="mb-3 font-display text-lg font-medium text-slate-950">ข่าวจากงานพัฒนานักศึกษา</h2>
      <div data-backward={previous?.backward} className={`${styles.stage} relative aspect-video overflow-hidden rounded-2xl lg:aspect-[21/9]`}>
        <div className={`absolute inset-0 ${previous ? styles.entering : ""}`}>
          {link ? (
            link.external ? (
              <a href={link.href} target="_blank" rel="noopener noreferrer" className={linkClass} aria-label={linkLabel}>
                <SlideImage slide={slide} />
              </a>
            ) : (
              <Link href={link.href} className={linkClass} aria-label={linkLabel}>
                <SlideImage slide={slide} />
              </Link>
            )
          ) : (
            <SlideImage slide={slide} />
          )}
        </div>

        {previous ? (
          <div
            className={`${styles.leaving} absolute inset-0 z-[1]`}
            aria-hidden="true"
            onAnimationEnd={() => setPrevious(null)}
          >
            <SlideImage slide={previous.slide} decorative />
          </div>
        ) : null}

        {slides.length > 1 ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-1 z-10 flex items-center justify-center px-4">
            {slides.map((item, slideIndex) => (
              <button
                key={item.id}
                type="button"
                aria-label={`ไปสไลด์ ${slideIndex + 1}`}
                aria-current={slideIndex === index ? "true" : undefined}
                onClick={() => setRequest({ index: slideIndex, backward: slideIndex < index })}
                className="pointer-events-auto grid min-h-8 min-w-8 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <span aria-hidden="true" className={`h-2 rounded-full shadow-sm ring-1 ring-slate-900/30 ${
                  slideIndex === index ? "w-5 bg-white" : "w-2 bg-white/70"
                }`} />
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
