import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { hasSeenTour, locatorOf, markTourSeen, placeTourSteps, tourPage, tourPageOf, tourRoleOf, type TourRole } from "./product-tour";
import { TOUR_PAGES } from "./product-tour-steps";

const app = "src/app/(app)";
const MENU_SOURCES: Partial<Record<TourRole, string>> = {
  ADVISOR: `${app}/advisor/page.tsx`,
  STUDENT_DEVELOPMENT: `${app}/student-development/page.tsx`,
  MENTAL_HEALTH: `${app}/mental-health/page.tsx`,
  EXECUTIVE: `${app}/executive/page.tsx`,
  ADMIN: "src/components/admin-shell.tsx",
};
const sources = (folder: string): string => readdirSync(folder, { withFileTypes: true, recursive: true })
  .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !/product-tour|\.test\./.test(entry.name))
  .map((entry) => readFileSync(`${entry.parentPath}/${entry.name}`, "utf8")).join("\n");
const everyStep = Object.entries(TOUR_PAGES).flatMap(([role, pages]) =>
  Object.entries(pages).flatMap(([page, { steps }]) => steps.map((step) => ({ role: role as TourRole, page, step }))));

test("ชื่อเมนู ปุ่ม และหัวข้อในทัวร์ยังมีอยู่จริงในระบบ", () => {
  const code = sources("src");
  for (const { role, page, step } of everyStep) {
    if ("menu" in step) {
      assert.match(readFileSync(MENU_SOURCES[role]!, "utf8"), new RegExp(`label(=|: )"${step.menu}"`), `${role} ไม่มีเมนู ${step.menu}`);
    } else if (!("target" in step)) {
      const words = "button" in step ? step.button : "group" in step ? step.group : step.panel;
      assert.ok(code.includes(words), `${role}/${page} ไม่พบคำว่า ${words}`);
    }
  }
});

test("ทุกหน้ามีทัวร์ของตัวเอง", () => {
  const views = (role: TourRole) => [...readFileSync(MENU_SOURCES[role]!, "utf8").matchAll(/value === "([a-z-]+)"/g)].map(([, view]) => view);
  for (const role of ["ADVISOR", "STUDENT_DEVELOPMENT", "MENTAL_HEALTH"] as const) {
    const known = views(role).filter((view) => view !== "dashboard");
    assert.ok(known.length > 3);
    for (const view of known) assert.notEqual(tourPageOf(role, { ADVISOR: "/advisor", STUDENT_DEVELOPMENT: "/student-development", MENTAL_HEALTH: "/mental-health" }[role], `?view=${view}`), "home", `${role} ${view}`);
  }
  const adminPages = readdirSync(`${app}/admin`, { withFileTypes: true }).filter((entry) => entry.isDirectory())
    .filter(({ name }) => !readFileSync(`${app}/admin/${name}/page.tsx`, "utf8").includes("redirect("));
  assert.ok(adminPages.length > 5);
  for (const { name } of adminPages) assert.equal(tourPageOf("ADMIN", `/admin/${name}`, ""), name);
});

test("แต่ละหน้าสั้นพอ และหน้าแรกจบที่ปุ่มวิธีใช้งาน", () => {
  for (const { role, page, step } of everyStep) {
    assert.ok(step.text.length <= 70 && step.title, `${role}/${page} ${step.title}`);
  }
  for (const pages of Object.values(TOUR_PAGES)) {
    for (const [page, { steps }] of Object.entries(pages)) assert.ok(steps.length > 0 && steps.length <= (page === "home" ? 8 : 6), page);
    assert.deepEqual(locatorOf(pages.home.steps.at(-1)!), { selector: '[data-tour="help"]' });
  }
});

test("รู้ว่าเปิดหน้าไหนอยู่ รวมหน้ารายละเอียดและที่อยู่เดิม", () => {
  assert.equal(tourRoleOf("/student-development"), "STUDENT_DEVELOPMENT");
  assert.equal(tourRoleOf("/student/assessment"), "STUDENT");
  assert.equal(tourRoleOf("/privacy"), undefined);
  const cases: [TourRole, string, string, string][] = [
    ["ADVISOR", "/advisor", "", "home"], ["ADVISOR", "/advisor", "?view=unknown", "home"], ["ADVISOR", "/advisor", "?view=constructor", "home"],
    ["ADVISOR", "/advisor", "?view=advisees", "advisees"], ["ADVISOR", "/advisor", "?view=advisees&student=x", "advisee"],
    ["ADVISOR", "/advisor", "?view=learning&issue=x", "learning-issue"], ["ADVISOR", "/advisor", "?view=observations", "referrals"],
    ["STUDENT_DEVELOPMENT", "/student-development", "?view=welfare", "monitor"],
    ["MENTAL_HEALTH", "/mental-health", "?view=cases&referral=x", "case"],
    ["ADMIN", "/admin", "?view=audit", "audit"],
    ["STUDENT", "/student/assessment/take/abc", "", "take"], ["STUDENT", "/student/advisor/consultation-room", "", "consultation-room"],
  ];
  for (const [role, path, search, page] of cases) assert.equal(tourPageOf(role, path, search), page, `${path}${search}`);
  assert.deepEqual(["chat", "take", "consultation-room"].map((page) => tourPage("STUDENT", page).manual), [true, true, true], "ไม่ขัดจังหวะคนที่กำลังคุยหรือทำแบบประเมิน");
});

test("ข้ามจุดที่ไม่เห็นบนจอ และรวมเมนูเป็นขั้นเดียวบนมือถือ", () => {
  const { steps } = TOUR_PAGES.ADVISOR.home;
  const desktop = placeTourSteps(steps, ({ selector }) => !selector.includes("menu-button") && !selector.includes("คำขอปรึกษา"));
  assert.equal(desktop.length, steps.length - 1);
  assert.equal(desktop.find(({ title }) => title === "นักศึกษาในที่ปรึกษา")?.side, "right");
  const mobile = placeTourSteps(steps, ({ selector }) => !selector.startsWith("#staff-desktop-menu"));
  assert.deepEqual(mobile.map(({ title }) => title), ["เริ่มจากตรงนี้ทุกวัน", "หนึ่งแถวต่อหนึ่งคน", "นัดใน 7 วัน", "เมนูทั้งหมดอยู่ที่นี่", "กลับมาดูได้เสมอ"]);
});

test("จำว่าดูแล้วแยกตามบัญชี บทบาท และหน้า แม้เบราว์เซอร์ไม่ให้เก็บข้อมูล", () => {
  const store = new Map<string, string>();
  const localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } };
  Object.assign(globalThis, { window: { localStorage } });
  markTourSeen("u1", "ADVISOR", "home");
  markTourSeen("u1", "ADVISOR", "advisees");
  assert.deepEqual([...store.keys()], ["nucare:tour-v1:u1:ADVISOR", "nucare:tour-v1:u1:ADVISOR:advisees"]);
  assert.deepEqual([hasSeenTour("u1", "ADVISOR", "home"), hasSeenTour("u1", "ADVISOR", "learning"), hasSeenTour("u2", "ADVISOR", "home")], [true, false, false]);
  const blocked = () => { throw new Error("blocked"); };
  Object.assign(globalThis, { window: { localStorage: { getItem: blocked, setItem: blocked } } });
  assert.equal(hasSeenTour("u3", "ADMIN", "home"), false);
  markTourSeen("u3", "ADMIN", "home");
  assert.equal(hasSeenTour("u3", "ADMIN", "home"), true);
});
