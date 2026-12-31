import Link from "next/link";
import { CircleCheck, ListTodo } from "lucide-react";
import type { ReactNode } from "react";
import { InlineLoader } from "@/components/ui/page-loader";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import type { StudentHomePendingRequest } from "@/lib/student-consultation-inbox";
import {
  getStudentSurveyHref,
  getStudentSurveyKey,
  getSurveyClosesAtLabel,
  STUDENT_ASSESSMENT_PATH,
  type StudentSurveyItem,
} from "@/lib/student-survey";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY } from "@/lib/ui-classes";

const MAX_SURVEYS = 3;
const actionClass = "min-h-11 shrink-0 whitespace-nowrap px-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0057A8]";

type WaitingRow = {
  key: string;
  title: string;
  detail?: string;
  status?: ReactNode;
  href: string;
  action: string;
  primary?: boolean;
};

/** รวมแบบประเมิน คำขอปรึกษา และข้อมูลติดต่อที่ยังค้างไว้ในรายการเดียว ปุ่มทึบมีเฉพาะเรื่องแรกที่นักศึกษาต้องทำ */
export function StudentWaitingSection({ surveys, request, needsPhone, loading, error, className = "" }: {
  surveys: readonly StudentSurveyItem[];
  request: StudentHomePendingRequest | null;
  needsPhone: boolean;
  loading: boolean;
  /** ข้อผิดพลาดพร้อมปุ่มลองใหม่ แสดงต่อท้ายรายการที่โหลดได้ */
  error?: ReactNode;
  className?: string;
}) {
  const rows: WaitingRow[] = surveys.slice(0, MAX_SURVEYS).map((survey, index) => {
    const deadline = getSurveyClosesAtLabel(survey);
    return {
      key: getStudentSurveyKey(survey),
      title: survey.title,
      detail: deadline ? `ปิดรับ ${deadline}` : undefined,
      href: getStudentSurveyHref(survey),
      action: "ทำแบบประเมิน",
      primary: index === 0,
    };
  });
  if (request) {
    rows.push({
      key: "request",
      title: request.summaryText,
      status: <span className={`${STATUS_BADGE_COMPACT} ${request.badgeClassName}`}>{request.statusLabel}</span>,
      href: "/student/advisor",
      action: "ดูคำขอ",
    });
  }
  if (needsPhone) {
    rows.push({
      key: "phone",
      title: "เพิ่มเบอร์ติดต่อ",
      detail: "เพื่อให้คณะติดต่อคุณหรือผู้ปกครองได้เมื่อจำเป็น",
      href: "/student/profile",
      action: "กรอกเบอร์",
    });
  }

  return (
    <section id="orientation-survey" aria-labelledby="home-waiting" className={`scroll-mt-28 ${className}`}>
      <h2 id="home-waiting" className="flex items-center gap-2.5 font-display text-lg font-medium text-slate-950">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-800">
          <ListTodo className="size-4" aria-hidden="true" />
        </span>
        เรื่องที่รออยู่
      </h2>
      {rows.length > 0 ? (
        <ul className="mt-2 divide-y divide-slate-200">
          {rows.map((row) => (
            <li key={row.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 py-4 last:pb-0">
              <div className="min-w-0 flex-1 basis-40">
                <p className="font-semibold leading-6 text-slate-950 [overflow-wrap:anywhere]">{row.title}</p>
                {row.detail ? <p className="mt-1 text-sm leading-6 text-slate-600">{row.detail}</p> : null}
                {row.status ? <p className="mt-1.5 flex">{row.status}</p> : null}
              </div>
              <Link
                href={row.href}
                aria-label={`${row.action}: ${row.title}`}
                className={`${row.primary ? UI_BUTTON_PRIMARY : UI_BUTTON_SECONDARY} ${actionClass}`}
              >
                {row.action}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {surveys.length > MAX_SURVEYS ? (
        <Link href={STUDENT_ASSESSMENT_PATH} className={`${UI_BUTTON_SECONDARY} ${actionClass} mt-4`}>
          ดูแบบประเมินทั้งหมด {surveys.length} รายการ
        </Link>
      ) : null}
      {loading ? <InlineLoader label="กำลังโหลดเรื่องที่รออยู่" rows={1} className="mt-4" /> : null}
      {error}
      {!loading && !error && rows.length === 0 ? (
        <p className="mt-4 flex items-center gap-2 text-sm leading-6 text-slate-700">
          <CircleCheck className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
          ตอนนี้ไม่มีเรื่องที่รออยู่
        </p>
      ) : null}
    </section>
  );
}
