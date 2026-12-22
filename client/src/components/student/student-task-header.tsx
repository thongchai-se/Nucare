import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { UI_BUTTON_SECONDARY } from "@/lib/ui-classes";

type StudentTaskHeaderProps = { backLabel: string; title: ReactNode } & (
  { href: string; onBack?: never; disabled?: never } |
  { href?: never; onBack: () => void; disabled?: boolean }
);

export function StudentTaskHeader({ backLabel, title, href, onBack, disabled }: StudentTaskHeaderProps) {
  const backClass = `${UI_BUTTON_SECONDARY} min-h-11 max-lg:size-11 max-lg:shrink-0 max-lg:p-0`;
  const backContent = <><ArrowLeft className="ui-arrow ui-arrow-back size-5 lg:size-4" aria-hidden="true" /><span className="hidden lg:inline">{backLabel}</span></>;

  return (
    <header className="flex items-center gap-3 lg:block lg:space-y-4">
      {href ? <Link href={href} aria-label={backLabel} className={backClass}>{backContent}</Link> : (
        <button type="button" aria-label={backLabel} className={backClass} onClick={onBack} disabled={disabled}>{backContent}</button>
      )}
      <h1 className="min-w-0 break-words font-display text-xl font-medium text-slate-950 lg:text-3xl">{title}</h1>
    </header>
  );
}
