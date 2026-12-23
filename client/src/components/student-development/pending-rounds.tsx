import { formatRoundName } from "@/lib/student-development-reminder";
import type { OpenRound, PendingStudent } from "./types";

/** ชื่อแบบที่นักศึกษาคนนี้ยังไม่ได้ทำ */
export function PendingRounds({ student, openRounds }: { student: PendingStudent; openRounds: OpenRound[] }) {
  return (
    <ul className="space-y-1 text-sm text-slate-700">
      {openRounds.filter(({ id }) => student.pendingWaveIds.includes(id)).map((round) => (
        <li key={round.id} className="[overflow-wrap:anywhere]">{formatRoundName(round)}</li>
      ))}
    </ul>
  );
}
