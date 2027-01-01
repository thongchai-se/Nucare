import { useState } from "react";
import { FollowUpEntry } from "@/components/follow-up-entry";
import type { CareEntry, CareSessionRecord } from "@/lib/care-entries";
import { CARE_ACTIVITY_LABELS, CARE_PROGRESS_LABELS } from "@/lib/care-record";
import { presentClinicalNote } from "@/lib/clinical-note-display";
import { UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";

const RECENT_COUNT = 5;
const SUMMARY = "w-fit cursor-pointer py-3 text-sm font-semibold text-[#0057A8] hover:underline";

/** รูปแบบและความก้าวหน้าของการพบหนึ่งครั้ง */
export const sessionMeta = ({ activityType, progress }: Pick<CareSessionRecord, "activityType" | "progress">): string =>
  [activityType && CARE_ACTIVITY_LABELS[activityType], progress && `อาการ${CARE_PROGRESS_LABELS[progress]}`].filter(Boolean).join(" · ");

function SessionNote({ session, open }: { session: CareSessionRecord; open: boolean }) {
  const meta = sessionMeta(session);
  return (
    <details open={open} className="mt-1">
      <summary className={SUMMARY}>บันทึกฉบับเต็ม</summary>
      <div className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-900 [overflow-wrap:anywhere]">
        {meta ? <p className="text-xs font-semibold text-slate-700">{meta}</p> : null}
        <p className="whitespace-pre-wrap">{presentClinicalNote(session.summary)}</p>
        <p className="whitespace-pre-wrap">{presentClinicalNote(session.interventionPlan)}</p>
        {session.confidentialNotes ? (
          <details>
            <summary className={SUMMARY}>แสดงบันทึกลับ</summary>
            <p className="whitespace-pre-wrap rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950">{presentClinicalNote(session.confidentialNotes)}</p>
          </details>
        ) : null}
      </div>
    </details>
  );
}

/** ประวัติการดูแลทุกแบบของเคสตามลำดับเวลา ผู้เรียกใช้รหัสเคสเป็น key */
export function CareHistory({ entries }: { entries: readonly CareEntry[] }) {
  const [showAll, setShowAll] = useState(false);
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-slate-200">
        {(showAll ? entries : entries.slice(0, RECENT_COUNT)).map(({ id, date, contactType, byName, followUp, session }) => (
          <FollowUpEntry
            key={id} note={followUp?.note}
            entry={{
              id, contactType, createdAt: date, recordedByName: byName, careLevel: followUp?.careLevel ?? null,
              symptoms: followUp?.symptoms ?? null, issue: followUp?.issue ?? null, outcome: followUp?.outcome ?? null,
            }}
          >
            {session ? <SessionNote session={session} open={!followUp} /> : null}
          </FollowUpEntry>
        ))}
      </ul>
      {entries.length > RECENT_COUNT ? (
        <button type="button" aria-expanded={showAll} onClick={() => setShowAll((value) => !value)} className={UI_ACTION_SECONDARY_COMPACT}>
          {showAll ? "แสดงน้อยลง" : `ดูทั้งหมด (${entries.length})`}
        </button>
      ) : null}
    </div>
  );
}
