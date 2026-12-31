"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, MessageCircleQuestion } from "lucide-react";
import { HomeConsultationDialog, type ConsultationAdvisee } from "@/components/home-consultation-dialog";
import { RoleToast } from "@/components/role-toast";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { CARE_MAP_GROUPS, countCareGroups } from "@/lib/home-care";
import { RISK_BADGE_CLASS, RISK_LABELS, type RiskLevelKey } from "@/lib/risk-labels";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_INLINE_ACTION, UI_STATUS_ACTIVE } from "@/lib/ui-classes";

type Advisee = ConsultationAdvisee & { riskLevel: RiskLevelKey; openLearningIssueCount: number };

const ACTION_CLASS = "min-h-11 w-full sm:w-auto";
/** เส้นแผนผัง: แนวตั้งเชื่อมทุกกลุ่ม และแยกเข้าแต่ละแถว */
const BRANCH_CLASS = "relative py-4 pl-7 before:absolute before:left-0 before:top-7 before:w-5 before:border-t-2 before:border-slate-300 after:absolute after:left-0 after:top-0 after:h-full after:border-l-2 after:border-slate-300 last:after:h-7";

function CareBranch({ label, badgeClass, count, steps }: { label: string; badgeClass: string; count: ReactNode; steps: readonly string[] }) {
  return (
    <li className={BRANCH_CLASS}>
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 sm:grid-cols-[10rem_5rem_minmax(0,1fr)]">
        <span className={`w-fit rounded-full px-3 py-1 text-sm font-semibold ${badgeClass}`}>{label}</span>
        <span className="text-right tabular-nums text-slate-900 sm:text-left">{count}</span>
        <span className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-700 sm:col-span-1">
          {steps.map((step, index) => (
            <Fragment key={step}>
              {index ? <ArrowRight className="size-4 shrink-0 text-slate-500" aria-hidden="true" /> : null}
              <span>{step}</span>
            </Fragment>
          ))}
        </span>
      </div>
    </li>
  );
}

/** แผนผังการดูแลและปุ่มขอปรึกษาสำหรับอาจารย์ แสดงเฉพาะจำนวน ไม่มีรายชื่อบนหน้าแรก */
export function HomeCareMap() {
  const [students, setStudents] = useState<Advisee[] | null>(null);
  const [error, setError] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toast, setToast] = useState("");
  const openButtonRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError("");
    try {
      const { data } = await api.get<{ students: Advisee[] }>("/api/advisor/students", { signal });
      setStudents(data.students);
    } catch (cause) {
      if (!signal?.aborted) setError(getApiErrorMessage(cause, "โหลดข้อมูลนักศึกษาไม่สำเร็จ กรุณาลองใหม่"));
    }
  }, []);

  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    return () => request.abort();
  }, [load]);

  const counts = useMemo(() => countCareGroups(students ?? []), [students]);
  // นับซ้ำกับกลุ่มผลประเมินได้ เพราะคนเดียวกันมีทั้งสองเรื่องได้
  const learningCount = (students ?? []).filter(({ openLearningIssueCount }) => openLearningIssueCount > 0).length;

  return (
    <section id="care-map" aria-labelledby="care-map-heading" className="border-t border-slate-100 bg-white py-6 sm:py-8 lg:py-10">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 id="care-map-heading" className="text-pretty text-2xl font-bold leading-tight text-slate-900 sm:text-3xl">แผนผังการดูแลนักศึกษา</h2>
          <button
            ref={openButtonRef}
            type="button"
            onClick={() => setDialogOpen(true)}
            disabled={!students}
            className={`${UI_BUTTON_PRIMARY} ${ACTION_CLASS}`}
          >
            <MessageCircleQuestion className="size-4 shrink-0" aria-hidden="true" /> ขอปรึกษาการดูแลนักศึกษา
          </button>
        </div>

        {error ? (
          <InlineAlert className="mt-5">
            <span className="flex flex-wrap items-center justify-between gap-2">
              {error}
              <button type="button" onClick={() => void load()} className={UI_INLINE_ACTION}>ลองใหม่</button>
            </span>
          </InlineAlert>
        ) : !students ? (
          <div className="mt-5"><InlineLoader label="กำลังโหลดแผนผังการดูแล" rows={4} /></div>
        ) : (
          <div className="mt-5 grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-center lg:gap-8">
            <div>
              <p className="font-semibold text-slate-900">นักศึกษาในที่ปรึกษา</p>
              <p className="mt-1 text-slate-600">
                <span className="text-3xl font-bold tabular-nums text-slate-900">{students.length.toLocaleString("th-TH")}</span> คน
              </p>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">แบ่งตามผลประเมินล่าสุด คนเดียวกันอาจมีปัญหาการเรียนด้วย</p>
              {students.length ? (
                <Link href="/advisor?view=advisees" className={`${UI_BUTTON_SECONDARY} ${ACTION_CLASS} mt-4`}>ดูรายชื่อ</Link>
              ) : null}
            </div>
            <ul>
              {CARE_MAP_GROUPS.map(({ key, steps }) => (
                <CareBranch
                  key={key}
                  label={RISK_LABELS[key]}
                  badgeClass={RISK_BADGE_CLASS[key]}
                  count={<><b className="text-lg">{counts[key].toLocaleString("th-TH")}</b> คน</>}
                  steps={steps}
                />
              ))}
              <CareBranch
                label="ปัญหาการเรียน/ฝึก"
                badgeClass={`${UI_STATUS_ACTIVE} whitespace-nowrap`}
                count={<><b className="text-lg">{learningCount.toLocaleString("th-TH")}</b> คน</>}
                steps={["วางแผนช่วยเหลือ", "ประสานอาจารย์ผู้สอนหรืออาจารย์นิเทศ"]}
              />
            </ul>
          </div>
        )}
      </div>

      {dialogOpen && students ? (
        <HomeConsultationDialog
          advisees={students}
          fallbackFocusRef={openButtonRef}
          onClose={() => setDialogOpen(false)}
          onSent={(message) => {
            setDialogOpen(false);
            setToast(message);
          }}
        />
      ) : null}
      <RoleToast open={Boolean(toast)} title={toast} onClose={() => setToast("")} />
    </section>
  );
}
