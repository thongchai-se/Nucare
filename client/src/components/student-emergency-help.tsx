import { PhoneCall } from "lucide-react";
import { MENTAL_HEALTH_HOTLINE } from "@/lib/phone-display";

export function StudentEmergencyHelp({ inline = false }: { inline?: boolean }) {
  return (
    <a
      id="emergency-help"
      href={`tel:${MENTAL_HEALTH_HOTLINE}`}
      className={`inline-flex items-center gap-2.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-red-700 motion-reduce:transition-none ${
        inline
          ? "min-h-11 rounded-lg px-2 text-sm font-semibold text-red-800 hover:bg-red-50 active:bg-red-100"
          : "fixed bottom-[calc(5rem+max(0.65rem,env(safe-area-inset-bottom)))] right-[max(1rem,env(safe-area-inset-right))] z-[110] min-h-14 rounded-2xl bg-red-700 px-4 py-2 text-white shadow-lg hover:bg-red-800 active:bg-red-900 sm:right-[max(1.5rem,env(safe-area-inset-right))] xl:bottom-6"
      }`}
    >
      <PhoneCall className={`shrink-0 ${inline ? "size-4" : "size-5"}`} aria-hidden="true" />
      {inline ? (
        <span>สายด่วน<span className="sr-only">สุขภาพจิต</span> <span className="tabular-nums">{MENTAL_HEALTH_HOTLINE}</span></span>
      ) : (
        <span>
          <span className="block text-sm font-semibold leading-5">โทรสายด่วนสุขภาพจิต <span className="tabular-nums">{MENTAL_HEALTH_HOTLINE}</span></span>{" "}
          <span className="block text-xs leading-5 text-red-50">เพื่อปรึกษาเรื่องเครียดหรือกังวล</span>
        </span>
      )}
    </a>
  );
}
