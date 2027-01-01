"use client";

import { BookOpen, Flag, MessagesSquare, Send, type LucideIcon } from "lucide-react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";

export type ReportChoice = "learning" | "observation" | "refer" | "consult";

const CHOICES: { id: ReportChoice; icon: LucideIcon; title: string; hint: string }[] = [
  { id: "learning", icon: BookOpen, title: "การเรียนหรือการฝึก", hint: "ขาดเรียน ขาดฝึก คะแนนต่ำ ส่งงานไม่ครบ" },
  { id: "observation", icon: Flag, title: "อารมณ์ พฤติกรรม หรือความสัมพันธ์", hint: "นักศึกษาที่ไม่ได้อยู่ในที่ปรึกษาของคุณ ระบบแจ้งที่ปรึกษาของเขา" },
  { id: "refer", icon: Send, title: "ส่งนักศึกษาในที่ปรึกษาให้ผู้เชี่ยวชาญ", hint: "เลือกชื่อจากรายการ แล้วกดส่งต่อ" },
  { id: "consult", icon: MessagesSquare, title: "ปรึกษางานพัฒนานักศึกษาก่อน", hint: "ทุน ที่พัก ความเป็นอยู่ หรือยังไม่แน่ใจว่าควรทำอย่างไร" },
];

/** จุดเริ่มต้นเดียวของการแจ้งเรื่องนักศึกษา เลือกตามสิ่งที่พบ แล้วระบบพาไปฟอร์มที่ถูกต้อง */
export function ReportChoiceDialog({ hasAdvisees, onChoose, onClose }: {
  hasAdvisees: boolean;
  onChoose: (choice: ReportChoice) => void;
  onClose: () => void;
}) {
  return (
    <AppDialogShell labelledBy="report-choice-title" onEscape={onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId="report-choice-title" title="แจ้งเรื่องอะไร" onClose={onClose} />
      <ul className="min-h-0 space-y-2 overflow-y-auto p-5 sm:p-6">
        {CHOICES.filter(({ id }) => id !== "refer" || hasAdvisees).map(({ id, icon: Icon, title, hint }) => (
          <li key={id}>
            <button
              type="button" onClick={() => onChoose(id)}
              className="flex w-full items-center gap-3.5 rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-[#0057A8] hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0057A8]"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-blue-50 text-[#0057A8]"><Icon className="size-5" aria-hidden /></span>
              <span className="min-w-0">
                <span className="block text-base font-semibold text-slate-950">{title}</span>
                <span className="mt-0.5 block text-sm text-slate-600">{hint}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </AppDialogShell>
  );
}
