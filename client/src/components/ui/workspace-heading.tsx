import type { ReactNode } from "react";
import { UI_PAGE_DESCRIPTION, UI_PAGE_TITLE } from "@/lib/ui-classes";

type WorkspaceHeadingProps = {
  title: string;
  description?: ReactNode;
  /** ปุ่มหรือตัวกรองระดับหน้า วางชิดขวาบนจอกว้าง */
  actions?: ReactNode;
};

/** หัวหน้าทำงานของบุคลากร ใช้รูปแบบเดียวกันทุกบทบาทเพื่อให้ผู้ใช้หาตำแหน่งชื่อหน้าและปุ่มหลักได้ที่เดิม */
export function WorkspaceHeading({ title, description, actions }: WorkspaceHeadingProps) {
  return (
    <div className="ui-split-row flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className={UI_PAGE_TITLE}>{title}</h1>
        {description ? <p className={UI_PAGE_DESCRIPTION}>{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}
