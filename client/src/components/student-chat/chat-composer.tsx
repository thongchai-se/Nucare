"use client";

import { useRef } from "react";
import { SendHorizontal } from "lucide-react";
import { useVisibleViewportHeight } from "@/hooks/use-visible-viewport-height";

type ChatComposerProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
};

const inputLayout = "col-start-1 row-start-1 whitespace-pre-wrap break-words px-2.5 py-2.5 text-base leading-6 [overflow-wrap:anywhere]";

export function ChatComposer({
  value,
  onChange,
  onSubmit,
}: ChatComposerProps) {
  const form = useRef<HTMLFormElement>(null);
  const canSend = value.trim().length > 0;
  useVisibleViewportHeight(form);

  return (
    <form
      ref={form}
      className="flex items-end gap-2 rounded-2xl border border-slate-300 bg-slate-50 p-1.5 transition-colors focus-within:border-[#0057A8] focus-within:bg-white motion-reduce:transition-none"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSubmit();
      }}
    >
      <div className="grid min-w-0 flex-1">
        <label className="sr-only" htmlFor="student-chat-input">
          พิมพ์ข้อความ
        </label>
        <div aria-hidden="true" className={`invisible max-h-32 min-h-11 overflow-hidden ${inputLayout}`}>
          {value}{"\u200b"}
        </div>
        <textarea
          id="student-chat-input"
          value={value}
          maxLength={2000}
          rows={1}
          enterKeyHint="send"
          placeholder="พิมพ์ข้อความ…"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          className={`h-full min-h-0 w-full min-w-0 resize-none overflow-y-auto bg-transparent text-slate-950 outline-none placeholder:text-slate-600 ${inputLayout}`}
        />
      </div>
      <button
        type="submit"
        disabled={!canSend}
        aria-label="ส่งข้อความ"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#0057A8] text-white ui-press transition-colors hover:bg-[#00468a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0057A8] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 motion-reduce:transition-none"
      >
        <SendHorizontal className="size-5" aria-hidden="true" />
      </button>
    </form>
  );
}
