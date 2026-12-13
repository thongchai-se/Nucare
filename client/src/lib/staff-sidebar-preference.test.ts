import assert from "node:assert/strict";
import { test } from "node:test";
import { getStaffSidebarCollapsed, setStaffSidebarCollapsed, subscribeStaffSidebar } from "./staff-sidebar-preference";

const preferenceKey = "nucare:staff-sidebar-collapsed";

test("อ่านสถานะที่บันทึกไว้และแจ้งเมื่อค่าจากแท็บอื่นเปลี่ยน", (t) => {
  const events = new EventTarget();
  const storage = new Map([[preferenceKey, "true"]]);
  const browser = Object.assign(events, { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  } });
  Object.defineProperty(globalThis, "window", { value: browser, configurable: true });
  t.after(() => { Reflect.deleteProperty(globalThis, "window"); });

  assert.equal(getStaffSidebarCollapsed(), true);
  const seen: boolean[] = [];
  const unsubscribe = subscribeStaffSidebar(() => seen.push(getStaffSidebarCollapsed()));
  setStaffSidebarCollapsed(false);
  assert.equal(storage.get(preferenceKey), "false");
  events.dispatchEvent(Object.assign(new Event("storage"), { key: "other-preference" }));
  storage.set(preferenceKey, "true");
  events.dispatchEvent(Object.assign(new Event("storage"), { key: preferenceKey }));
  unsubscribe();
  setStaffSidebarCollapsed(false);
  assert.deepEqual(seen, [false, true]);
});

test("จำสถานะล่าสุดในหน้าเว็บเมื่อเบราว์เซอร์ไม่อนุญาตให้เขียนค่า", (t) => {
  let allowWrite = false;
  const storage = new Map([[preferenceKey, "false"]]);
  const browser = Object.assign(new EventTarget(), { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (!allowWrite) throw new Error("storage unavailable");
      storage.set(key, value);
    },
  } });
  Object.defineProperty(globalThis, "window", { value: browser, configurable: true });
  t.after(() => { Reflect.deleteProperty(globalThis, "window"); });

  setStaffSidebarCollapsed(true);
  assert.equal(getStaffSidebarCollapsed(), true);
  assert.equal(storage.get(preferenceKey), "false");
  allowWrite = true;
  setStaffSidebarCollapsed(false);
  assert.equal(getStaffSidebarCollapsed(), false);
});
