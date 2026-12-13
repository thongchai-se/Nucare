import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { purgeStaleStudentChatMemories } from "./memory";

test("ล้างบันทึกแชทรุ่นเดิมตามระยะเก็บ 90 วัน", async () => {
  const now = new Date("2026-12-07T00:00:00.000Z");
  const db = {
    studentChatMemory: {
      deleteMany: async (query: { where: { updatedAt: { lt: Date } } }) => {
        assert.equal(query.where.updatedAt.lt.toISOString(), "2026-09-08T00:00:00.000Z");
        return { count: 2 };
      },
    },
  } as Pick<PrismaClient, "studentChatMemory">;
  assert.equal(await purgeStaleStudentChatMemories(db, { now }), 2);
});
