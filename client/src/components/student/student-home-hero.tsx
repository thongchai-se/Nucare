import Image from "next/image";
import Link from "next/link";
import { MessageCircleHeart, MessagesSquare } from "lucide-react";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY } from "@/lib/ui-classes";

const actionClass = "min-h-12 max-sm:px-4 max-[359px]:w-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0057A8]";

/** ส่วนต้นของหน้าหลักนักศึกษา วางทางเข้าขอคำปรึกษาไว้กับภาพให้เป็นจุดแรกที่เห็น */
export function StudentHomeHero({ advisorHref, showAiChat }: { advisorHref: string; showAiChat: boolean }) {
  return (
    <header className="grid overflow-hidden rounded-[1.25rem] bg-[#dcebfa] md:grid-cols-[1.1fr_1fr]">
      <div className="min-w-0 self-center px-5 py-6 sm:px-8 sm:py-8 lg:px-10 lg:py-12">
        <h1 className="font-display text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-tight text-[#112f55]">พื้นที่ดูแลใจ</h1>
        <p className="mt-2 max-w-sm text-base leading-7 text-[#2f4a6b]">เลือกขอคำปรึกษาได้เมื่อคุณพร้อม</p>
        <div className="mt-5 flex flex-wrap gap-2.5">
          <Link href={advisorHref} className={`${UI_BUTTON_PRIMARY} ${actionClass}`}>
            <MessagesSquare className="size-5" aria-hidden="true" />
            ขอคำปรึกษา
          </Link>
          {showAiChat ? (
            <Link href={`${advisorHref}?choose=ai`} className={`${UI_BUTTON_SECONDARY} ${actionClass}`}>
              <MessageCircleHeart className="size-5" aria-hidden="true" />
              คุยกับเพื่อน AI
            </Link>
          ) : null}
        </div>
      </div>
      <div className="relative h-32 max-[359px]:h-24 sm:h-44 md:h-auto">
        <Image
          src="/home-media/wellbeing/hero-listen.webp"
          alt=""
          fill
          sizes="(min-width: 1360px) 610px, (min-width: 768px) 48vw, calc(100vw - 32px)"
          priority
          className="object-cover object-[center_35%]"
        />
      </div>
    </header>
  );
}
