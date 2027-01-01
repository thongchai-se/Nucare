import type { ReactNode } from "react";
import { RosterMobileCard, RosterMobileList, RosterRow, RosterTable, RosterTd } from "./roster-table";

export type RecordColumn<T> = {
  key: string;
  label: string;
  /** ความกว้างเป็นเปอร์เซ็นต์ รวมกับคอลัมน์จัดการแล้วควรได้ 100% */
  width: string;
  render: (item: T) => ReactNode;
};

/** ปุ่มในแถว เรียงปุ่มรองก่อน ปุ่มหลักอยู่ขวาสุดเสมอ */
export function RowActions({ children, mobile = false }: { children: ReactNode; mobile?: boolean }) {
  return <div data-tour="row-actions" className={`flex flex-wrap items-center gap-2 ${mobile ? "[&>*]:flex-1" : "justify-end"}`}>{children}</div>;
}

/**
 * ตารางรายการมาตรฐานของทุกบทบาท กำหนดแค่คอลัมน์กับปุ่ม หน้าตา ระยะห่าง และแบบมือถือมาจากที่นี่ที่เดียว
 * คอลัมน์แรกคือชื่อ คอลัมน์สุดท้ายคือจัดการและชิดขวา ใช้ภายใน RosterTableCard
 */
export function RecordTable<T>({ items, rowKey, columns, actions, actionsWidth = "24%", emptyMessage, label, busy = false }: {
  items: readonly T[];
  rowKey: (item: T) => string;
  columns: readonly RecordColumn<T>[];
  /** คืน null เมื่อแถวนั้นไม่มีสิ่งที่กดได้ */
  actions?: (item: T) => ReactNode;
  actionsWidth?: string;
  emptyMessage: ReactNode;
  /** ชื่อตารางสำหรับโปรแกรมอ่านหน้าจอ */
  label: string;
  /** กำลังโหลดหน้าถัดไปโดยแสดงแถวเดิมไว้ */
  busy?: boolean;
}) {
  return (
    <div aria-busy={busy || undefined} className={busy ? "opacity-60 transition-opacity" : undefined}>
      <RosterTable
        scrollLabel={label}
        emptyMessage={emptyMessage}
        columns={[
          ...columns.map(({ key, label: heading, width }) => ({ key, label: heading, width })),
          ...(actions ? [{ key: "actions", label: "จัดการ", width: actionsWidth, align: "right" as const }] : []),
        ]}
      >
        {items.map((item) => (
          <RosterRow key={rowKey(item)}>
            {columns.map(({ key, render }) => <RosterTd key={key} className="[overflow-wrap:anywhere]">{render(item)}</RosterTd>)}
            {actions ? <RosterTd align="right"><RowActions>{actions(item)}</RowActions></RosterTd> : null}
          </RosterRow>
        ))}
      </RosterTable>
      <RosterMobileList emptyMessage={emptyMessage}>
        {items.map((item) => {
          const buttons = actions?.(item);
          return (
            <RosterMobileCard key={rowKey(item)}>
              {columns.map(({ key, render }) => <div key={key} className="text-sm text-slate-700 [overflow-wrap:anywhere]">{render(item)}</div>)}
              {buttons ? <RowActions mobile>{buttons}</RowActions> : null}
            </RosterMobileCard>
          );
        })}
      </RosterMobileList>
    </div>
  );
}
