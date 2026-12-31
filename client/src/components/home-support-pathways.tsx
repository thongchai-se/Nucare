import { useId } from "react";
import Image from "next/image";
import { ArrowRight, MessageCircle, Users, type LucideIcon } from "lucide-react";
import { InlineLoader } from "@/components/ui/page-loader";

type HomeSupportPathwaysProps = {
  heading: string;
  onOpenAdvisor: () => void;
  onOpenChat?: () => void;
  accountLoading: boolean;
  chatSettingLoading: boolean;
};

type SupportPathwayProps = {
  icon: LucideIcon;
  label: string;
  description: string;
  onOpen: () => void;
};

function SupportPathway({ icon: Icon, label, description, onOpen }: SupportPathwayProps) {
  const id = useId();

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-description`}
        className="flex min-h-[4.5rem] w-full items-center gap-3 px-1 py-3 text-start transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-800 sm:px-2"
      >
        <span className="grid size-8 shrink-0 place-items-center text-blue-800">
          <Icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span id={`${id}-label`} className="block text-sm font-semibold text-slate-900 sm:text-base">{label}</span>
          <span id={`${id}-description`} className="mt-0.5 block text-sm leading-relaxed text-slate-600">{description}</span>
        </span>
        <ArrowRight className="ui-arrow size-4 shrink-0 text-blue-800" aria-hidden="true" />
      </button>
    </li>
  );
}

export function HomeSupportPathways({ heading, onOpenAdvisor, onOpenChat, accountLoading, chatSettingLoading }: HomeSupportPathwaysProps) {
  return (
    <section
      id="pathways"
      aria-labelledby="pathways-heading"
      className="grid scroll-mt-24 grid-cols-1 items-center gap-4 border-t border-slate-200 pt-5 sm:gap-6 sm:pt-8 md:grid-cols-[minmax(0,1fr)_minmax(0,0.88fr)] md:gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-10"
    >
      <Image
        src="/home-media/conversation-watercolor.webp"
        alt=""
        width={900}
        height={600}
        sizes="(min-width: 1152px) 640px, (min-width: 1024px) calc(60vw - 4rem), (min-width: 768px) 49vw, min(464px, calc(100vw - 0.5rem))"
        className="aspect-[19/10] w-[calc(100%_+_1.5rem)] max-w-[29rem] justify-self-center object-cover md:w-full md:max-w-[40rem] lg:justify-self-end"
      />

      <div className="w-full min-w-0 md:max-w-lg lg:max-w-[26rem]">
        <h3 id="pathways-heading" className="text-pretty text-xl font-semibold leading-snug text-slate-900 sm:text-2xl lg:text-3xl">
          {heading}
        </h3>
        <ul className="mt-3 divide-y divide-slate-200 border-y border-slate-200 sm:mt-4">
          {accountLoading ? (
            <li><InlineLoader label="กำลังตรวจสอบบัญชี" rows={1} /></li>
          ) : <SupportPathway
            icon={Users}
            label="ขอคำปรึกษาอาจารย์"
            description="เลือกอาจารย์เพื่อขอนัดคุย"
            onOpen={onOpenAdvisor}
          />}
          {chatSettingLoading || (accountLoading && onOpenChat) ? (
            <li><InlineLoader label="กำลังโหลดช่องทางแชท" rows={1} /></li>
          ) : onOpenChat ? (
            <SupportPathway
              icon={MessageCircle}
              label="แชทกับผู้ช่วย AI"
              description="พิมพ์เล่าเรื่องที่กังวลผ่านแชท"
              onOpen={onOpenChat}
            />
          ) : null}
        </ul>
      </div>
    </section>
  );
}
