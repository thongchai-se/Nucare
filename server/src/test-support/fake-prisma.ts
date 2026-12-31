import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { prisma } from "../lib/prisma";

type FakeMethod = (args: any) => unknown;
/** ตารางและคำสั่งที่ชุดทดสอบเตรียมไว้ เช่น { user: { findMany: async () => [] } } */
export type FakeTables = Record<string, Record<string, FakeMethod> | FakeMethod>;

/**
 * ฐานข้อมูลจำลองสำหรับ unit test เรียกคำสั่งที่ไม่ได้เตรียมไว้แล้วล้มทันที
 * เพื่อให้รู้ว่าโค้ดอ่านหรือเขียนตารางใดเกินจากที่คาด
 */
export function fakeDb<T>(tables: FakeTables): T {
  const fail = (name: string) => () => assert.fail(`ไม่ได้เตรียม ${name} ไว้ในฐานข้อมูลจำลอง`);
  const db: Record<string, unknown> = {
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    $transaction: async (work: unknown) => typeof work === "function" ? work(proxy) : Promise.all(work as Promise<unknown>[]),
  };
  for (const [name, value] of Object.entries(tables)) {
    db[name] = typeof value === "function" ? value : new Proxy(value, {
      get: (methods, method) => methods[String(method)] ?? fail(`${name}.${String(method)}`),
    });
  }
  const proxy = new Proxy(db, {
    get: (target, name) => {
      if (name in target) return target[String(name)];
      if (typeof name === "symbol" || name === "then") return undefined;
      return new Proxy({}, { get: (_, method) => fail(`${name}.${String(method)}`) });
    },
  });
  return proxy as T;
}

/** แทนตารางของ prisma ตัวกลางด้วยข้อมูลจำลอง แล้วคืนค่าเดิมเมื่อจบการทดสอบ */
export function useFakePrisma(t: TestContext, tables: FakeTables): void {
  const db = fakeDb<Record<string, unknown>>(tables);
  const client = prisma as unknown as Record<string, unknown>;
  for (const name of [...new Set([...Object.keys(tables), "$transaction", "$queryRaw", "$executeRaw"])]) {
    const original = client[name];
    const set = (value: unknown) => Object.defineProperty(client, name, { configurable: true, writable: true, value });
    set(db[name]);
    t.after(() => { set(original); });
  }
}
