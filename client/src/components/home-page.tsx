"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Phone,
  PhoneCall,
} from "lucide-react";
import { useAuth } from "@/context/auth.context";
import { useSiteSettings } from "@/context/site-settings.context";
import AuthPopup from "@/components/auth-popup";
import { SiteAnnouncementDialog } from "@/components/site-announcement-dialog";
import { useAnnouncementVisibility } from "@/hooks/use-announcement-visibility";
import { HomeCareMap } from "@/components/home-care-map";
import { HomeHeroBanner } from "@/components/home-hero-banner";
import { HomeMediaSection } from "@/components/home-media-section";
import { HomeStatisticBar } from "@/components/home-statistic-bar";
import { HomeSupportPathways } from "@/components/home-support-pathways";
import { PublicHeader } from "@/components/public-header";
import LegalFooter from "@/components/legal-footer";
import { SkeletonBlock, SkeletonRegion } from "@/components/ui/page-loader";
import { getPostLoginPath, getSafeNextPath } from "@/lib/auth-routes";
import { MENTAL_HEALTH_HOTLINE } from "@/lib/phone-display";
import { getDefaultRole, getRoleHomePath, hasRole } from "@/lib/roles";
import { resolveHomeTexts, type HomeSection } from "@/lib/site-settings";
import { takeSsoNextPath } from "@/lib/sso-login";
import { UI_BUTTON_PRIMARY } from "@/lib/ui-classes";

const ASSESSMENT_PATH = "/student/assessment";
const ADVISOR_PATH = "/student/advisor";
const FEATURE_ACTION_CLASS = "min-h-11 max-w-full text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800";
const SUPPORT_ACTION_CLASS = `${UI_BUTTON_PRIMARY} ${FEATURE_ACTION_CLASS}`;

type LoginRequest = { nextPath: string | null; ssoStatus: string | null };

/** เก็บปลายทางใน URL เพื่อเปิดต่อหลังโหลดใหม่ และล้างเมื่อปิดล็อกอิน */
function syncLoginQuery(request: LoginRequest | null) {
  const url = new URL(window.location.href);
  url.searchParams.delete("sso");
  if (request) url.searchParams.set("auth", "login");
  else url.searchParams.delete("auth");

  if (request?.nextPath) url.searchParams.set("next", request.nextPath);
  else url.searchParams.delete("next");

  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
}

export function HomePage() {
  const router = useRouter();
  const { user, isAuthenticated, loading } = useAuth();
  const { settings: { studentAiChatEnabled, announcement, hiddenHomeSections = [], homeTexts }, loading: settingsLoading } = useSiteSettings();
  const texts = resolveHomeTexts(homeTexts);
  const shows = (section: HomeSection) => !hiddenHomeSections.includes(section);
  const showGuestActions = !isAuthenticated;
  const roleHomePath = useMemo(() => {
    const role = getDefaultRole(user);
    return role ? getRoleHomePath(role) : getRoleHomePath("STUDENT");
  }, [user]);
  const isStudentUser = Boolean(user?.roles?.includes("STUDENT") || user?.role === "STUDENT");

  const [loginRequest, setLoginRequest] = useState<LoginRequest | null>(null);
  const publicAnnouncement = useAnnouncementVisibility("public", announcement?.enabled ? announcement.revision : null, true);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);

  const openAuthPopup = (nextPath?: string) => {
    const request = { nextPath: getSafeNextPath(nextPath), ssoStatus: null };
    setLoginRequest(request);
    syncLoginQuery(request);
  };

  /** พานักศึกษาไปฟีเจอร์จริง หรือเปิดล็อกอินพร้อม next สำหรับผู้เยี่ยมชม */
  const goToStudentFeature = (nextPath: string) => {
    if (isAuthenticated && isStudentUser) {
      router.push(nextPath);
      return;
    }

    if (isAuthenticated) {
      router.push(roleHomePath);
      return;
    }

    openAuthPopup(nextPath);
  };

  const closeAuthPopup = useCallback(() => {
    setLoginRequest(null);
    syncLoginQuery(null);
  }, []);

  useEffect(() => {
    const syncPopupFromUrl = () => {
      const query = new URLSearchParams(window.location.search);
      setLoginRequest(query.get("auth") === "login" ? {
        nextPath: getSafeNextPath(query.get("next")), ssoStatus: query.get("sso"),
      } : null);
    };

    syncPopupFromUrl();
    window.addEventListener("popstate", syncPopupFromUrl);

    return () => {
      window.removeEventListener("popstate", syncPopupFromUrl);
    };
  }, []);

  useEffect(() => {
    if (!user || !loginRequest) return;
    // คนที่เข้าระบบอยู่แล้ว เช่นเปิดจากลิงก์ในอีเมล ไปหน้าทำงานของตัวเองได้เลย
    const nextPath = loginRequest.ssoStatus === "done" ? takeSsoNextPath(window.sessionStorage) : loginRequest.nextPath;
    router.replace(getPostLoginPath(nextPath, user));
  }, [loginRequest, router, user]);

  return (
    <div className="overflow-x-clip">
      <div className="fixed inset-0 -z-20 bg-[radial-gradient(circle_at_15%_20%,rgba(186,230,253,0.55),transparent_36%),radial-gradient(circle_at_82%_8%,rgba(125,211,252,0.45),transparent_32%),linear-gradient(135deg,#f8fafc_0%,#f0f9ff_40%,#eef2ff_100%)]" />
      <div className="fixed inset-0 -z-10 bg-[linear-gradient(120deg,transparent_0%,rgba(255,255,255,0.35)_40%,transparent_80%)]" />

      <PublicHeader activePath="/" onLogin={openAuthPopup} mobileMenuButtonRef={mobileMenuButtonRef} />

      <main className="relative flex min-h-screen flex-col">
        {/* แถบเมนูลอยอยู่ด้านบน จึงเว้นที่ไว้เมื่อไม่มีภาพประชาสัมพันธ์ */}
        {shows("banner") ? <HomeHeroBanner /> : <div className="h-16 bg-white sm:h-20" />}

        {hasRole(user, "EXECUTIVE") ? <HomeStatisticBar /> : null}
        {hasRole(user, "ADVISOR") ? <HomeCareMap /> : null}

        <HomeMediaSection showActivities={shows("activities")} showVideo={shows("videos")} />

        {shows("assessment") || shows("support") ? <section id="support" aria-labelledby="support-heading" className="border-t border-slate-100 bg-white py-6 sm:py-8 lg:py-10">
          <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 sm:px-6 lg:gap-8 lg:px-8">
            {shows("assessment") ? <div className="grid grid-cols-2 items-center gap-x-3 gap-y-4 md:grid-cols-[minmax(0,0.88fr)_minmax(0,1fr)] md:gap-x-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-x-10">
              <div className="contents md:block lg:w-full lg:max-w-[22rem] lg:justify-self-end">
                <h2 id="support-heading" className="col-span-2 text-pretty text-2xl font-bold leading-tight text-slate-900 sm:text-3xl">
                  {texts.heading}
                </h2>

                <div className="min-w-0 md:mt-4">
                  <h3 className="text-pretty text-base font-semibold leading-snug text-slate-900 sm:text-xl">{texts.assessmentTitle}</h3>
                  <p className="mb-3 mt-1 text-balance text-sm leading-relaxed text-slate-600 sm:text-base">
                    {texts.assessmentDescription}
                  </p>
                  {loading ? (
                    <SkeletonRegion label="กำลังตรวจสอบบัญชี">
                      <SkeletonBlock className="h-11 w-36 max-w-full" />
                    </SkeletonRegion>
                  ) : showGuestActions || isStudentUser ? (
                    <button
                      type="button"
                      onClick={() => goToStudentFeature(ASSESSMENT_PATH)}
                      className={SUPPORT_ACTION_CLASS}
                    >
                      ดูแบบประเมิน <ArrowRight className="ui-arrow size-4 shrink-0" aria-hidden="true" />
                    </button>
                  ) : (
                    <Link href={roleHomePath} className={SUPPORT_ACTION_CLASS}>
                      ไปที่แดชบอร์ด <ArrowRight className="ui-arrow size-4 shrink-0" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </div>

              <Image
                src="/home-media/assessment-watercolor.webp"
                alt=""
                width={840}
                height={560}
                sizes="(min-width: 1152px) 640px, (min-width: 1024px) calc(60vw - 4rem), (min-width: 768px) 49vw, min(320px, calc(50vw - 0.75rem))"
                className="pointer-events-none col-start-2 row-start-2 aspect-[5/3] w-[calc(100%_+_1.25rem)] max-w-xs justify-self-center object-cover md:col-auto md:row-auto md:w-full md:max-w-[40rem] lg:justify-self-start"
              />
            </div> : <h2 id="support-heading" className="text-2xl font-bold leading-tight text-slate-900 sm:text-3xl">{texts.heading}</h2>}

            {shows("support") ? <HomeSupportPathways
              heading={texts.supportHeading}
              onOpenAdvisor={() => goToStudentFeature(ADVISOR_PATH)}
              onOpenChat={studentAiChatEnabled ? () => goToStudentFeature("/student/chat") : undefined}
              accountLoading={loading}
              chatSettingLoading={settingsLoading}
            /> : null}
          </div>
        </section> : null}

        <section id="emergency" className="relative z-0 mt-auto bg-red-600 py-6 sm:py-8">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 sm:gap-6 sm:px-6 lg:px-8">
            <div className="flex shrink-0 items-center gap-2 text-white sm:gap-4">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/20 sm:size-12">
                <PhoneCall className="size-4 sm:size-6" aria-hidden="true" />
              </div>
              <h3 className="whitespace-nowrap text-base font-bold sm:text-2xl">ช่วยเหลือด่วน</h3>
            </div>
            <a
              href={`tel:${MENTAL_HEALTH_HOTLINE}`}
              className="flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-white px-3 text-xs font-bold text-red-600 shadow-md transition-colors hover:bg-red-50 min-[375px]:text-sm sm:min-h-12 sm:px-8 sm:text-[15px]"
            >
              <Phone className="hidden size-5 shrink-0 sm:block" aria-hidden="true" /> สายด่วนสุขภาพจิต {MENTAL_HEALTH_HOTLINE}
            </a>
          </div>
        </section>
      </main>

      {announcement && publicAnnouncement.visible && !loading && !loginRequest ? (
        <SiteAnnouncementDialog
          {...announcement}
          onClose={() => publicAnnouncement.dismiss()}
          onSnooze={() => publicAnnouncement.dismiss(announcement.snoozeDays)}
        />
      ) : null}

      <AuthPopup
        isOpen={!loading && !isAuthenticated && loginRequest !== null}
        nextPath={loginRequest?.nextPath ?? null}
        ssoStatus={loginRequest?.ssoStatus ?? null}
        onClose={closeAuthPopup}
        fallbackFocusRef={mobileMenuButtonRef}
      />

      <LegalFooter compact />
    </div>
  );
}

