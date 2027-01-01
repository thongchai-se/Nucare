import { roleHomePathMap } from "@/lib/roles";
import { TOUR_PAGES, type TourPage, type TourRole, type TourStep } from "./product-tour-steps";

export type { TourRole } from "./product-tour-steps";

const ALL_ROLES = Object.keys(TOUR_PAGES) as TourRole[];

/** บทบาทของหน้าที่เปิดอยู่ บัญชีหลายบทบาทจึงได้ทัวร์ตรงกับหน้าที่ใช้ */
export const tourRoleOf = (pathname: string | null): TourRole | undefined =>
  ALL_ROLES.find((role) => pathname === roleHomePathMap[role] || pathname?.startsWith(`${roleHomePathMap[role]}/`));

/** ที่อยู่เดิมของเมนูที่รวมเข้าหน้าอื่นแล้ว */
const VIEW_ALIAS: Partial<Record<TourRole, Record<string, string>>> = {
  ADVISOR: { observations: "referrals" },
  STUDENT_DEVELOPMENT: { reviews: "monitor", welfare: "monitor" },
  MENTAL_HEALTH: { referrals: "queue", appointments: "cases" },
};

/** ชื่อหน้าจากที่อยู่ รวมหน้ารายละเอียดของแต่ละคน ที่อยู่ที่ไม่รู้จักแสดงหน้าแรกอยู่แล้ว */
export function tourPageOf(role: TourRole, pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  const segments = pathname.slice(roleHomePathMap[role].length).split("/").filter(Boolean);
  if (role === "STUDENT" && segments[1] === "take") return "take";
  const view = segments.at(-1) ?? params.get("view") ?? "home";
  const page = VIEW_ALIAS[role]?.[view] ?? view;
  if (role === "ADVISOR" && page === "advisees" && params.get("student")) return "advisee";
  if (role === "ADVISOR" && page === "learning" && params.get("issue")) return "learning-issue";
  if (role === "MENTAL_HEALTH" && page === "cases" && params.get("referral")) return "case";
  return Object.hasOwn(TOUR_PAGES[role], page) ? page : "home";
}

export const tourPage = (role: TourRole, page: string): TourPage => TOUR_PAGES[role][page] ?? TOUR_PAGES[role].home;

/** วิธีหาจุดบนหน้า text = ต้องขึ้นต้นด้วยคำนี้ · closest = ใช้กรอบที่ครอบอยู่แทน */
export type Locator = { selector: string; text?: string; closest?: "parent" | "section" };
export type PlacedStep = {
  locator: Locator; title: string; text: string;
  /** ด้านที่วางคำอธิบาย เมนูด้านข้างวางทางขวาเพื่อไม่บังเมนูถัดไป */
  side: "right" | "bottom";
};

const MENU_BUTTON: Locator = { selector: '[data-tour="menu-button"]' };
const BUTTONS = "main button, main a";

export function locatorOf(step: TourStep): Locator {
  if ("menu" in step) return { selector: `#staff-desktop-menu [title="${step.menu}"]` };
  if ("button" in step) return { selector: BUTTONS, text: step.button };
  if ("group" in step) return { selector: BUTTONS, text: step.group, closest: "parent" };
  if ("panel" in step) return { selector: "main h2, main h3, main h4", text: step.panel, closest: "section" };
  return { selector: step.target };
}

/**
 * เหลือเฉพาะจุดที่เห็นบนจอจริง เช่น เมนูที่บัญชีนี้ไม่มีสิทธิ์ หรือปุ่มที่ยังไม่มีรายการให้กด
 * มือถือซ่อนเมนูด้านข้างไว้ จึงรวมเมนูทั้งหมดเป็นขั้นเดียวที่ปุ่มเปิดเมนู
 */
export function placeTourSteps(steps: readonly TourStep[], isVisible: (locator: Locator) => boolean): PlacedStep[] {
  const menusHidden = isVisible(MENU_BUTTON);
  const menus = steps.flatMap((step) => "menu" in step ? step.menu : []);
  const placed = steps.flatMap((step): PlacedStep[] => {
    const { title, text } = step;
    if (!("menu" in step)) return [{ locator: locatorOf(step), title, text, side: "bottom" }];
    if (!menusHidden) return [{ locator: locatorOf(step), title, text, side: "right" }];
    return step.menu === menus[0]
      ? [{ locator: MENU_BUTTON, title: "เมนูทั้งหมดอยู่ที่นี่", text: `กดเพื่อเปิดเมนู เช่น ${menus.slice(0, 3).join(" ")}`, side: "bottom" }]
      : [];
  });
  return placed.filter(({ locator }) => isVisible(locator));
}

/** หน้าแรกใช้ชื่อเดิม คนที่ดูไปแล้วจึงไม่ต้องดูซ้ำ */
const seenKey = (userId: string, role: TourRole, page: string) => `nucare:tour-v1:${userId}:${role}${page === "home" ? "" : `:${page}`}`;
/** ใช้แทนเมื่อเบราว์เซอร์ไม่ให้เก็บข้อมูล เพื่อไม่ให้เด้งซ้ำระหว่างเปิดหน้านี้ */
const seenThisVisit = new Set<string>();

/** ผู้ใช้คนนี้ดูจบหรือกดข้ามทัวร์ของหน้านี้แล้ว แยกตามบัญชีเพราะอาจใช้เครื่องร่วมกัน */
export function hasSeenTour(userId: string, role: TourRole, page: string): boolean {
  const key = seenKey(userId, role, page);
  if (seenThisVisit.has(key)) return true;
  try {
    return window.localStorage.getItem(key) === "done";
  } catch {
    return false;
  }
}

export function markTourSeen(userId: string, role: TourRole, page: string): void {
  const key = seenKey(userId, role, page);
  seenThisVisit.add(key);
  try {
    window.localStorage.setItem(key, "done");
  } catch {
    // เก็บไม่ได้ก็ไม่เด้งซ้ำจนกว่าจะเปิดหน้าใหม่
  }
}
