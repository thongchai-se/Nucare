"use client";

import { ReactNode } from "react";
import { MenuSectionHeading } from "@/components/menu-section-heading";

type StaffSidebarSectionProps = {
  children: ReactNode;
  title: string;
};

export function StaffSidebarSection({ children, title }: StaffSidebarSectionProps) {
  return (
    <div className="space-y-0.5 border-t border-transparent first:border-t-0 group-data-[collapsed]/sidebar:border-slate-200 motion-safe:group-data-[interactive]/sidebar:transition-colors">
      <MenuSectionHeading title={title} />
      {children}
    </div>
  );
}
