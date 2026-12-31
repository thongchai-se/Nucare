"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Clock, Play, PlayCircle } from "lucide-react";
import { HomeGalleryDialog } from "@/components/site-media/home-gallery-dialog";
import { InlineLoader, SkeletonBlock, SkeletonRegion } from "@/components/ui/page-loader";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { useListPagination } from "@/hooks/use-list-pagination";
import { filterMediaCategory } from "@/lib/media-category";
import { usePublicSiteMedia } from "@/hooks/use-public-site-media";
import { getYoutubeEmbedId, type HomeGalleryItem } from "@/lib/home-media";
import type { SiteMediaItemDto } from "@/lib/site-media-api";

const MEDIA_PAGE_SIZE = 9;
const HOME_ACTIVITY_CARD_VISIBILITY = ["flex", "hidden sm:flex", "hidden lg:flex"] as const;

/** ใช้ลิงก์เดียวกันสำหรับเปิดและแชร์รายละเอียดกิจกรรมบนหน้าแรก */
function activityHash(id: string) {
  return `#activity-${encodeURIComponent(id)}`;
}

function YoutubePlayerCard({
  title,
  url,
  library,
}: {
  title: string;
  url: string;
  library: boolean;
}) {
  const [playing, setPlaying] = useState(false);
  const playerRef = useRef<HTMLIFrameElement>(null);
  const youtubeId = getYoutubeEmbedId(url);
  const youtubePoster = youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg` : null;

  useEffect(() => {
    if (playing && !library) playerRef.current?.focus({ preventScroll: true });
  }, [playing, library]);

  if (!youtubeId) {
    return (
      <div className="flex aspect-video flex-col items-center justify-center gap-3 bg-slate-900 px-6 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white">
          <PlayCircle className="h-8 w-8" />
        </span>
        {title ? <p className="text-base font-semibold text-white">{title}</p> : null}
      </div>
    );
  }

  return (
    <div className="relative aspect-video w-full">
      {playing ? (
        <iframe
          ref={playerRef}
          title={title || "วิดีโอประชาสัมพันธ์"}
          src={`https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&rel=0&modestbranding=1`}
          className="absolute inset-0 h-full w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          className="group absolute inset-0 flex items-center justify-center"
          aria-label={title ? `เล่นวิดีโอ ${title}` : "เล่นวิดีโอ"}
        >
          {youtubePoster ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={youtubePoster}
              alt=""
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
          ) : (
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(59,130,246,0.35),transparent_42%),linear-gradient(160deg,#0f172a_0%,#1e293b_100%)]" />
          )}
          {!library && <span className="absolute inset-0 bg-slate-950/20 transition-colors group-hover:bg-slate-950/30" />}
          <span className="relative grid size-14 place-items-center rounded-full bg-white text-blue-800 shadow-sm transition-colors group-hover:bg-blue-50 group-focus-visible:ring-2 group-focus-visible:ring-blue-600 group-focus-visible:ring-offset-2">
            <Play aria-hidden="true" className="size-6 fill-current" />
          </span>
        </button>
      )}
    </div>
  );
}

function CollectionHeading({ title, href, linkText }: { title: string; href?: string; linkText?: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
      {href ? <h2 className="text-2xl font-semibold text-slate-900">{title}</h2>
        : <h1 className="text-3xl font-semibold text-slate-900 sm:text-4xl">{title}</h1>}
      {href && <Link href={href} className="inline-flex items-center gap-2 py-1 text-sm font-semibold text-blue-800 hover:underline">
        {linkText}<ArrowRight className="ui-arrow h-4 w-4" aria-hidden="true" />
      </Link>}
    </div>
  );
}

const cardStyle = "overflow-hidden rounded-xl border border-slate-200 bg-white";
const activityDate = new Intl.DateTimeFormat("th-TH", {
  dateStyle: "long",
  timeZone: "Asia/Bangkok",
});

function useMediaCategory<T extends { tag: string | null }>(items: T[]) {
  const [choice, setChoice] = useState("");
  return { ...filterMediaCategory(items, choice), setChoice };
}

function CategoryButtons({ label, categories, selected, setChoice }: {
  label: string; categories: string[]; selected: string; setChoice: (value: string) => void;
}) {
  if (!categories.length) return null;
  return (
    <div role="group" aria-label={label} className="mb-6 flex flex-wrap gap-2">
      {["", ...categories].map(category => (
        <button key={category} type="button" aria-pressed={category === selected}
          onClick={() => setChoice(category)}
          className="min-h-11 max-w-full break-words bg-slate-100 px-5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-200 focus-visible:outline-offset-2 aria-pressed:bg-[#176fa9] aria-pressed:text-white sm:px-7 sm:text-base">
          {category || "ทั้งหมด"}
        </button>
      ))}
    </div>
  );
}

function ActivityCollectionSkeleton({ preview }: { preview: boolean }) {
  return (
    <SkeletonRegion label="กำลังโหลดกิจกรรม">
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {HOME_ACTIVITY_CARD_VISIBILITY.map((visibility) => (
          <div key={visibility} className={`${cardStyle} ${preview ? visibility : "flex"} flex-col`}>
            <SkeletonBlock className="aspect-video w-full rounded-none" />
            <div className={`space-y-3 px-4 pb-4 pt-5 ${preview ? "sm:min-h-32" : "min-h-44"}`}>
              <SkeletonBlock className={`h-4 w-3/4 ${preview ? "" : "mx-auto"}`} />
              <SkeletonBlock className={`h-4 w-1/2 ${preview ? "" : "mx-auto"}`} />
              <SkeletonBlock className="h-3 w-24" />
            </div>
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** หน้าแรกและหน้ากิจกรรมใช้แหล่งข้อมูลเดียวกัน โดย API จำกัดจำนวนเฉพาะหน้าแรก */
export function ActivityCollection({ preview = false }: { preview?: boolean }) {
  const { items, isLoading } = usePublicSiteMedia("HOME_GALLERY", preview);
  const [selected, setSelected] = useState<HomeGalleryItem | null>(null);
  const [hash, setHash] = useState("");
  const filter = useMediaCategory(items);
  const pagination = useListPagination(filter.visible, filter.selected, {
    fixedRowsPerPage: MEDIA_PAGE_SIZE,
  });
  const pageItems = preview
    ? pagination.pageItems.slice(0, HOME_ACTIVITY_CARD_VISIBILITY.length)
    : pagination.pageItems;

  useEffect(() => {
    if (!preview) return;
    const syncHash = () => setHash(window.location.hash);
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [preview]);

  const linkedActivity = preview ? pageItems.find((item) => activityHash(item.id) === hash) : undefined;
  const activeActivity = linkedActivity
    ? { ...linkedActivity, src: linkedActivity.imageUrl, alt: linkedActivity.altText || linkedActivity.title }
    : selected;

  /** ล้างเฉพาะลิงก์กิจกรรมที่เปิดอยู่ โดยรักษา query ของหน้าไว้ */
  const closeActivity = () => {
    if (linkedActivity && window.location.hash === hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      setHash("");
    }
    setSelected(null);
  };

  return (
    <section>
      {preview && <CollectionHeading title="กิจกรรมล่าสุด" href="/activities" linkText="ดูกิจกรรมทั้งหมด" />}
      {!preview && <CategoryButtons label="หมวดกิจกรรม" {...filter} />}
      {isLoading ? <ActivityCollectionSkeleton preview={preview} /> : pagination.total ? (
        <div className={`flex flex-wrap gap-[var(--activity-gap)] [--activity-gap:1.25rem] ${preview ? "" : "justify-center"}`}>
          {pageItems.map((item, index) => {
            const title = item.title || item.altText || "กิจกรรม";
            const label = `ดูรายละเอียดกิจกรรม ${item.title || item.altText || `กิจกรรมลำดับที่ ${index + 1}`}`;
            const className = `${cardStyle} ${preview ? HOME_ACTIVITY_CARD_VISIBILITY[index] : "flex"} group w-full min-w-0 flex-none flex-col text-left shadow-sm transition-colors hover:border-blue-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 sm:w-[calc((100%_-_var(--activity-gap))/2)] lg:w-[calc((100%_-_2*var(--activity-gap))/3)]`;
            const contents = (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img loading="lazy" src={item.imageUrl} alt={item.altText || item.title}
                  className="aspect-video w-full shrink-0 bg-slate-100 object-cover" />
                <span className="flex w-full flex-1 flex-col px-4 pb-4 pt-5">
                  <span className={`${preview ? "line-clamp-2 sm:min-h-12" : "line-clamp-4 h-24 text-center"} break-words text-base font-medium leading-6 text-slate-800`}>
                    {title}
                  </span>
                  <span className="mt-2 flex items-center gap-1.5 text-xs leading-5 text-slate-600">
                    <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                    <time dateTime={item.createdAt}>{activityDate.format(new Date(item.createdAt))}</time>
                  </span>
                  <span className={`mt-1 self-start text-sm font-semibold leading-5 ${preview ? "text-slate-600" : "text-blue-800 underline underline-offset-2 group-hover:text-blue-950"}`}>
                    อ่านต่อ
                  </span>
                </span>
              </>
            );

            return preview ? (
              <a key={item.id} href={activityHash(item.id)} aria-label={label} aria-haspopup="dialog" className={className}>
                {contents}
              </a>
            ) : (
              <button
                key={item.id}
                type="button"
                aria-label={label}
                className={className}
                onClick={() => setSelected({ ...item, src: item.imageUrl, alt: item.altText || item.title })}
              >
                {contents}
              </button>
            );
          })}
          {!preview && (
            <ListPaginationFooter
              total={pagination.total}
              rangeStart={pagination.rangeStart}
              rangeEnd={pagination.rangeEnd}
              currentPage={pagination.currentPage}
              canGoPrev={pagination.canGoPrev}
              canGoNext={pagination.canGoNext}
              onPrev={() => pagination.setCurrentPage((page) => Math.max(1, page - 1))}
              onNext={() => pagination.setCurrentPage((page) => page + 1)}
              className="w-full"
            />
          )}
        </div>
      ) : <p className="text-slate-600">ยังไม่มีกิจกรรมที่เผยแพร่</p>}
      {activeActivity && <HomeGalleryDialog item={activeActivity} onClose={closeActivity} />}
    </section>
  );
}

function VideoMediaCard({ item, library }: { item: SiteMediaItemDto; library: boolean }) {
  return (
    <article className={library ? cardStyle : "min-w-0"}>
      <div className={library ? undefined : "overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-md"}>
        <YoutubePlayerCard title={item.title} url={item.href || ""} library={library} />
      </div>
      {item.title && (library
        ? <h3 className="break-words px-4 py-3 font-semibold text-slate-900">{item.title}</h3>
        : <h3 className="mt-3 break-words font-semibold text-slate-900">{item.title}</h3>)}
    </article>
  );
}

function HomeFeaturedVideo() {
  const { items, isLoading } = usePublicSiteMedia("HOME_VIDEO", true);
  const video = items[0];
  if (!isLoading && !video) return null;

  return (
    <section
      aria-labelledby="featured-video-heading"
      className="grid items-center gap-x-6 gap-y-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-x-10"
    >
      <div className="sm:col-span-2">
        <h2 id="featured-video-heading" className="text-2xl font-semibold text-slate-900">วิดีโอแนะนำ</h2>
        <p className="mt-1 text-sm leading-relaxed text-slate-600 sm:text-base">คลิปประชาสัมพันธ์สำหรับนักศึกษาพยาบาล</p>
      </div>
      <div className="relative mx-auto aspect-[3/2] w-full max-w-56 sm:max-w-none">
        <Image
          src="/home-media/student-cat-watercolor.webp"
          alt=""
          fill
          sizes="(min-width: 1280px) 470px, (min-width: 640px) 40vw, 224px"
          className="object-contain"
        />
      </div>
      <div className="min-w-0">
        {isLoading ? (
          <SkeletonRegion label="กำลังโหลดคลิปประจำหน้าแรก">
            <SkeletonBlock className="aspect-video w-full rounded-2xl" />
            <SkeletonBlock className="mt-3 h-4 w-3/4" />
          </SkeletonRegion>
        ) : video ? <VideoMediaCard key={video.id} item={video} library={false} /> : null}
      </div>
    </section>
  );
}

/** แสดงคลังวิดีโอพร้อมตัวกรองหมวดของรายการที่เผยแพร่ */
export function VideoCollection() {
  const { items, isLoading } = usePublicSiteMedia("HOME_VIDEO");
  const filter = useMediaCategory(items);
  const pagination = useListPagination(filter.visible, filter.selected, {
    fixedRowsPerPage: MEDIA_PAGE_SIZE,
  });
  return (
    <section>
      <CategoryButtons label="หมวดวิดีโอ" {...filter} />
      {isLoading ? <InlineLoader variant="media" label="กำลังโหลดคลังวิดีโอ" /> : pagination.total ? (
        <div className={pagination.total === 1 ? "mx-auto max-w-4xl" : "grid items-start gap-6 sm:grid-cols-2 lg:grid-cols-3"}>
          {pagination.pageItems.map((item) => (
            <VideoMediaCard key={item.id} item={item} library />
          ))}
          <ListPaginationFooter
            total={pagination.total}
            rangeStart={pagination.rangeStart}
            rangeEnd={pagination.rangeEnd}
            currentPage={pagination.currentPage}
            canGoPrev={pagination.canGoPrev}
            canGoNext={pagination.canGoNext}
            onPrev={() => pagination.setCurrentPage((page) => Math.max(1, page - 1))}
            onNext={() => pagination.setCurrentPage((page) => page + 1)}
            className="col-span-full"
          />
        </div>
      ) : <p className="text-slate-600">ยังไม่มีวิดีโอที่เผยแพร่</p>}
    </section>
  );
}

export function HomeMediaSection({ showActivities = true, showVideo = true }: { showActivities?: boolean; showVideo?: boolean }) {
  if (!showActivities && !showVideo) return null;
  return <div id="media" className="bg-white">
    <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-8 sm:gap-10 sm:px-6 sm:py-10 lg:gap-12 lg:px-8 lg:py-14">
      {showActivities ? <ActivityCollection preview /> : null}
      {showVideo ? <HomeFeaturedVideo /> : null}
    </div>
  </div>;
}
