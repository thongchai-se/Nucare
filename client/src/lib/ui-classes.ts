/** ปุ่มยืนยันหลัก — แคปซูลทึบโทนแบรนด์ ไม่ใช้มุมกล่อง */
export const UI_BUTTON_PRIMARY =
  "inline-flex items-center justify-center gap-2 rounded-full bg-[#0057A8] px-5 py-2.5 text-sm font-semibold text-white shadow-sm ui-press ui-wave hover:bg-[#00468a] disabled:cursor-not-allowed disabled:opacity-50";

export const UI_BUTTON_SECONDARY =
  "inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm ui-press ui-wave ui-wave-soft hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

export const UI_BUTTON_DANGER =
  "inline-flex items-center justify-center gap-2 rounded-full border border-red-200 bg-white px-5 py-2.5 text-sm font-semibold text-red-600 ui-press hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50";

export const UI_BUTTON_SUCCESS =
  "inline-flex items-center justify-center gap-2 rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm ui-press hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50";

export const UI_BUTTON_GHOST =
  "inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-slate-600 ui-press hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50";

export const UI_CHIP_ACTIVE =
  "inline-flex min-h-9 shrink-0 items-center rounded-full bg-[#0057A8] px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap text-white shadow-sm ui-press hover:bg-[#00468a]";

export const UI_CHIP_INACTIVE =
  "inline-flex min-h-9 shrink-0 items-center rounded-full bg-white px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap text-slate-700 ring-1 ring-inset ring-slate-200 ui-press hover:bg-slate-50";

export const UI_FILTER_CHIP = {
  base: "rounded-full px-3.5 py-1.5 text-xs font-bold ui-press disabled:opacity-60",
  active: "bg-[#0057A8] text-white",
  inactive: "border border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:text-blue-700",
};

/** ชิปเลือกค่า (urgency / severity) — สีทึบเฉพาะตัวที่เลือก ตัวอื่นเป็นปุ่มขาวให้ดูกดได้ ไม่จาง */
export const UI_CHOICE_CHIP =
  "inline-flex min-h-10 flex-1 items-center justify-center rounded-full border px-3.5 py-2 text-xs font-semibold shadow-sm ui-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2";

export const UI_CHOICE_CHIP_SELECTED = "border-transparent text-white ring-2 ring-offset-2";
export const UI_CHOICE_CHIP_UNSELECTED = "border-slate-300 bg-white text-slate-800 hover:bg-slate-50 focus-visible:ring-[#0057A8]";

export const UI_CHOICE_CHIP_NEUTRAL = "bg-slate-600 hover:bg-slate-700 focus-visible:ring-slate-500";
export const UI_CHOICE_CHIP_PRIMARY = "bg-[#0057A8] hover:bg-[#00468a] focus-visible:ring-[#0057A8]";
export const UI_CHOICE_CHIP_DANGER = "bg-red-600 hover:bg-red-700 focus-visible:ring-red-500";
export const UI_CHOICE_CHIP_SUCCESS = "bg-emerald-600 hover:bg-emerald-700 focus-visible:ring-emerald-500";

export const UI_CARD =
  "rounded-2xl border border-slate-200/90 bg-white shadow-[0_10px_28px_-24px_rgba(15,23,42,0.45)]";

export const UI_CANVAS = "bg-slate-50";

export const UI_SELECTED_RECORD = "bg-blue-200 [&_.text-slate-600]:text-blue-900";

/** ชื่อหน้าทำงาน ใช้ทุกบทบาทเพื่อให้หน้าตาและตำแหน่งชื่อหน้าตรงกัน */
export const UI_PAGE_TITLE = "font-display text-xl font-semibold tracking-tight text-slate-950 sm:text-2xl";

/** คำอธิบายสั้นใต้ชื่อหน้า */
export const UI_PAGE_DESCRIPTION = "mt-1 text-sm leading-6 text-slate-600";

export const UI_SECTION_LABEL = "text-xs font-medium text-slate-600";

export const UI_TEXT_LINK =
  "text-sm font-semibold text-[#0057A8] transition-colors hover:text-[#003f7a]";

export const UI_INLINE_ACTION =
  "inline-flex items-center justify-center whitespace-nowrap gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 ui-press hover:border-slate-300 hover:bg-slate-50";

export const UI_BADGE_DEFAULT =
  "rounded-full bg-[#0057A8] px-2.5 py-1 text-[11px] font-semibold text-white";

export const UI_BADGE_MUTED = "rounded-full bg-slate-600 px-2.5 py-1 text-[11px] font-semibold text-white";

/** การ์ดสรุปสถานะ — พื้นกลางไม่ทับสีแบดจ์ */
export const UI_PANEL_NEUTRAL = "rounded-2xl border border-slate-200 bg-white px-4 py-3";

/** กล่องแจ้งข้อมูล — พื้นเทาอ่อน ตัวอักษร slate ไม่ใช้ฟ้าอ่อนตัดกับแบดจ์ */
export const UI_CALLOUT_INFO =
  "rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-700";

/** สถานะรอ / ค้าง — แคปซูลทึบอ่านชัดบนพื้นขาว */
export const UI_STATUS_PENDING = "bg-amber-700 text-white";
/** สถานะกำลังทำ / รับเรื่องแล้ว — ฟ้าแบรนด์ FON-KKU ทึบ */
export const UI_STATUS_ACTIVE = "bg-[#0057A8] text-white";
/** สถานะนัดหมาย / ขั้นกลาง — ส้มแบรนด์ทึบ */
export const UI_STATUS_SCHEDULED = "bg-[#AD3710] text-white";
/** สถานะเสร็จ / ปิดเรื่อง */
export const UI_STATUS_DONE = "bg-emerald-700 text-white";
/** สถานะเสี่ยง / เร่งด่วน / ขอยกเลิก */
export const UI_STATUS_DANGER = "bg-red-600 text-white";
/** สถานะกลางทาง / ยังไม่เสนอ — เทาทึบ (ห้าม pastel + text-white) */
export const UI_STATUS_NEUTRAL = "bg-slate-600 text-white";
/** สถานะเตือนยกเลิกกลางคิว — อำพันทึบแยกจาก pending */
export const UI_STATUS_CANCEL = "bg-amber-700 text-white";

/** ความเร่งด่วนต่ำ */
export const UI_SEVERITY_LOW = "bg-emerald-700 text-white";
/** ความเร่งด่วนปานกลาง */
export const UI_SEVERITY_MEDIUM = "bg-[#0057A8] text-white";
/** ความเร่งด่วนสูง */
export const UI_SEVERITY_HIGH = "bg-red-600 text-white";

/** ปุ่มในแถวและหัวการ์ด สูงเท่ากันทุกหน้า ห้ามกำหนดความสูงซ้ำในหน้า */
export const UI_ACTION_PRIMARY_COMPACT =
  "min-h-11 sm:min-h-10 inline-flex items-center justify-center whitespace-nowrap gap-1.5 rounded-full bg-[#0057A8] px-3.5 py-2 text-xs font-semibold text-white ui-press ui-wave hover:bg-[#00468a] disabled:cursor-not-allowed disabled:opacity-60";

export const UI_ACTION_SECONDARY_COMPACT =
  "min-h-11 sm:min-h-10 inline-flex items-center justify-center whitespace-nowrap gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 ui-press ui-wave ui-wave-soft hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

/** ปุ่มลบ/อันตรายในแถวตาราง */
export const UI_ACTION_DANGER_COMPACT =
  "min-h-11 sm:min-h-10 inline-flex items-center justify-center whitespace-nowrap gap-1.5 rounded-full border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 ui-press hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60";

export const UI_ACTION_SCHEDULE_COMPACT =
  "min-h-11 sm:min-h-10 inline-flex items-center justify-center whitespace-nowrap gap-1.5 rounded-full border border-[#F15A22]/25 bg-[#F15A22]/8 px-3.5 py-2 text-xs font-semibold text-[#C24712] ui-press hover:bg-[#F15A22]/15 disabled:cursor-not-allowed disabled:opacity-60";

export const UI_BUTTON_FULL_WIDTH = "w-full sm:w-auto";

export const STAFF_SIDEBAR_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0057A8]";

export const STAFF_SIDEBAR_FOOTER = "shrink-0 space-y-1 border-t border-slate-200 bg-white px-3 py-3";

export const STAFF_SIDEBAR_NAV_ITEM_BASE =
  `relative flex min-h-11 w-full items-center gap-2.5 rounded-lg py-2 pl-3.5 pr-3 text-left text-sm font-medium transition-colors ${STAFF_SIDEBAR_FOCUS}`;

export const STAFF_SIDEBAR_NAV_LABEL =
  "min-w-0 flex-1 truncate group-data-[collapsed]/sidebar:opacity-0 motion-safe:group-data-[interactive]/sidebar:transition-opacity";

export const STAFF_SIDEBAR_LOGOUT_BUTTON =
  `${STAFF_SIDEBAR_NAV_ITEM_BASE} text-slate-700 hover:bg-red-50 hover:text-red-800 disabled:opacity-60`;

export const STAFF_SIDEBAR_NAV_ITEM_ACTIVE =
  "bg-[#EAF3FB] font-semibold text-[#0057A8] ring-1 ring-inset ring-[#0057A8]/15";

export const STAFF_SIDEBAR_NAV_ITEM_INACTIVE =
  "text-slate-700 hover:bg-slate-100 hover:text-slate-950";

/** ให้แถบตราคณะและแถบหัวหน้าหลักอยู่ในแนวเดียวกัน */
export const STAFF_SIDEBAR_ASIDE =
  "group/sidebar sticky top-0 z-[31] hidden h-dvh w-72 shrink-0 flex-col border-r border-slate-200 bg-white data-[collapsed]:w-[4.5rem] motion-safe:data-[interactive]:transition-[width] motion-safe:data-[interactive]:duration-[220ms] motion-safe:data-[interactive]:ease-[cubic-bezier(0.2,0,0,1)] lg:flex";

export const STAFF_SIDEBAR_HEADER =
  "flex h-16 shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4";

export const STAFF_TOP_HEADER =
  "sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8";

export const STAFF_SIDEBAR_NAV_SCROLL = "min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3 py-4";

/** พื้นหลังป๊อปอัป — ทึบพอโฟกัส ไม่มืดทึบเกิน */
export const UI_DIALOG_BACKDROP = "bg-slate-900/45";

/** แผงป๊อปอัป — มุม 2xl + เงาลอย */
export const UI_DIALOG_PANEL =
  "rounded-2xl bg-white shadow-[0_24px_48px_-20px_rgba(15,23,42,0.35),0_8px_16px_-8px_rgba(15,23,42,0.12)]";

/** ปุ่มปิดมุมบนขวา */
export const UI_DIALOG_CLOSE =
  "absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full text-slate-600 ui-press hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 disabled:cursor-not-allowed disabled:opacity-60";

/** ปุ่มหลักในป๊อปอัป */
export const UI_DIALOG_PRIMARY =
  "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0057A8] px-4 text-sm font-semibold text-white ui-press ui-wave hover:bg-[#00468a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/35 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70 sm:w-auto";

/** ปุ่มรองในป๊อปอัป */
export const UI_DIALOG_SECONDARY =
  "inline-flex min-h-10 w-full items-center justify-center rounded-xl px-3 text-sm font-medium text-slate-600 ui-press hover:bg-slate-50 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto";

/** ปุ่มอันตรายในป๊อปอัป */
export const UI_DIALOG_DANGER =
  "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white ui-press hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/35 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70 sm:w-auto";

/** ปุ่มรองแบบมีขอบ (ยกเลิกในแถวปุ่ม) */
export const UI_DIALOG_CANCEL =
  "inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 ui-press ui-wave ui-wave-soft hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto";
