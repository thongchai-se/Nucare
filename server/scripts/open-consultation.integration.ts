import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

/** ทดสอบห้องสนทนาผ่าน Express และ PostgreSQL ในฐานทดสอบด้วยบัญชีจำลอง */
async function main() {
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.EMAIL_PROVIDER = "console";
  process.env.CHAT_PROVIDER = "mock";
  process.env.AUTH_RATE_LIMIT_MAX = "30";
  process.env.API_RATE_LIMIT_MAX = "2000";
  process.env.API_WRITE_RATE_LIMIT_MAX = "200";
  const [{ default: app }, { prisma }, { purgeExpiredOpenConsultations }] = await Promise.all([
    import("../src/index"), import("../src/lib/prisma"), import("../src/lib/open-consultation"),
  ]);
  const { HEALTH_DATA_CONSENT_VERSION } = await import("../src/lib/health-data-consent");
  const { getOrCreateSiteSettings, SITE_SETTINGS_ID } = await import("../src/lib/site-settings");
  // เปิดแชททั้งวันระหว่างทดสอบ เพื่อไม่ให้ผลขึ้นกับเวลาที่รัน
  const { chatEnabled, chatDays, chatStart, chatEnd } = await getOrCreateSiteSettings();
  await prisma.siteSettings.update({
    where: { id: SITE_SETTINGS_ID },
    data: { chatEnabled: true, chatDays: [1, 2, 3, 4, 5, 6, 7], chatStart: "00:00", chatEnd: "23:59" },
  });
  const earlierAudits = (await prisma.auditLog.findMany({ where: { entityType: "OpenConsultationRoom" }, select: { id: true } })).map(({ id }) => id);
  const http = app.listen(0, "127.0.0.1");
  const users: string[] = [];
  try {
    await once(http, "listening");
    const address = http.address();
    assert.ok(address && typeof address !== "string");
    const origin = `http://127.0.0.1:${address.port}`;
    const request = (path: string, cookie = "", body?: object) => fetch(origin + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const credential = randomUUID();
    const password = await bcrypt.hash(credential, 4);
    const account = async (role: Role, name: string, additionalRoles: Role[] = []) => {
      const user = await prisma.user.create({
        data: { role, name, email: `${randomUUID()}@test.invalid`, password, additionalRoles },
        select: { id: true, name: true, email: true },
      });
      users.push(user.id);
      const response = await request("/api/auth/login", "", { identifier: user.email, password: await fixturePassword(user.email!, credential) });
      assert.equal(response.status, 200);
      const cookie = response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
      assert.ok(cookie.includes("accessToken="));
      return { ...user, cookie };
    };
    const student = await account(Role.STUDENT, "Student Identity Fixture");
    const other = await account(Role.STUDENT, "Other Student Fixture", [Role.MENTAL_HEALTH]);
    await prisma.healthDataConsent.createMany({
      data: [student, other].map(({ id }) => ({ studentId: id, version: HEALTH_DATA_CONSENT_VERSION, granted: true })),
    });
    const specialist = await account(Role.MENTAL_HEALTH, "Specialist Identity Fixture");
    const second = await account(Role.MENTAL_HEALTH, "Second Specialist Fixture");
    const admin = await account(Role.ADMIN, "Admin Fixture");
    const studentPath = "/api/student/consultation-room";
    const staffPath = "/api/mental-health/consultation-room";
    const queueStatusPath = staffPath + "/queue-status";
    const read = async (path: string, cookie: string) => {
      const response = await request(path, cookie);
      assert.equal(response.status, 200);
      return response.json();
    };
    const nonce = () => randomUUID().replace(/-/g, "");
    const hideAccounts = (payload: unknown, ...accounts: Array<typeof student>) => {
      const json = JSON.stringify(payload);
      for (const identity of accounts) {
        for (const field of [identity.id, identity.name, identity.email]) assert.equal(json.includes(field!), false);
      }
    };

    assert.equal((await request(studentPath)).status, 401);
    assert.equal((await request(staffPath, student.cookie)).status, 403);
    assert.equal((await request(staffPath, admin.cookie)).status, 403);
    assert.equal((await request(queueStatusPath)).status, 401);
    assert.equal((await request(queueStatusPath, student.cookie)).status, 403);
    assert.equal((await request(queueStatusPath, admin.cookie)).status, 403);
    assert.equal((await request(queueStatusPath + "?roomId=unexpected", specialist.cookie)).status, 400);
    assert.deepEqual(await read(queueStatusPath, specialist.cookie), { count: 0 });
    assert.equal((await request(studentPath + "/start", student.cookie, { mode: "ANONYMOUS", specialistId: specialist.id })).status, 400);
    assert.equal((await request(studentPath + "/start", student.cookie, { mode: "ANONYMOUS" })).status, 204);
    assert.equal((await request(studentPath + "/start", student.cookie, { mode: "ANONYMOUS" })).status, 204);
    assert.equal((await request(studentPath + "/start", student.cookie, { mode: "IDENTIFIED" })).status, 409);
    const waiting = await read(studentPath, student.cookie);
    const roomId = waiting.room.id as string;
    assert.equal(waiting.room.joined, false);
    assert.equal(waiting.nextRoom, null);
    assert.deepEqual(await read(queueStatusPath, specialist.cookie), { count: 1 });
    assert.equal((await read(studentPath + `?roomId=${roomId}&after=0`, other.cookie)).room, null);
    const note = { roomId, body: "ข้อความทดสอบจากนักศึกษา", clientMessageId: nonce() };
    assert.equal((await request(studentPath + "/messages", student.cookie, note)).status, 404);
    assert.equal((await request(studentPath + "/messages", other.cookie, note)).status, 404);
    assert.equal((await request(studentPath + "/end", other.cookie, { roomId })).status, 404);

    const queue = await read(staffPath, specialist.cookie);
    assert.deepEqual(Object.keys(queue.nextRoom).sort(), ["createdAt", "id", "mode"]);
    assert.equal(queue.nextRoom.id, roomId);
    hideAccounts(queue, student, specialist);
    assert.equal((await request(studentPath + "/start", other.cookie, { mode: "IDENTIFIED" })).status, 204);
    const otherWaiting = (await read(studentPath, other.cookie)).room;
    assert.deepEqual(await read(queueStatusPath, specialist.cookie), { count: 2 });

    const claims = await Promise.all([specialist, second].map((account) => request(staffPath + "/claim", account.cookie, { roomId })));
    assert.deepEqual(claims.map((response) => response.status).sort(), [204, 409]);
    const winner = claims[0].status === 204 ? specialist : second;
    const denied = claims[0].status === 204 ? second : specialist;
    assert.deepEqual(await read(queueStatusPath, denied.cookie), { count: 1 });
    assert.equal((await request(studentPath + "/end", other.cookie, { roomId: otherWaiting.id })).status, 204);
    assert.deepEqual(await read(queueStatusPath, denied.cookie), { count: 0 });
    assert.equal((await request(staffPath + "/end", denied.cookie, { roomId })).status, 404);
    assert.equal((await read(staffPath + `?roomId=${roomId}&after=0`, denied.cookie)).room, null);
    for (const [path, cookie] of [[studentPath, student.cookie], [staffPath, winner.cookie]]) {
      const paired = await read(path, cookie);
      assert.equal(paired.room.joined, true);
      assert.equal(paired.room.peerName, null);
      hideAccounts(paired, student, winner);
    }
    assert.equal((await request(studentPath + "/messages", student.cookie, { ...note, body: "  " })).status, 400);
    assert.equal((await request(studentPath + "/messages", student.cookie, { ...note, body: "x".repeat(2001) })).status, 400);
    assert.equal((await request(studentPath + "/messages", student.cookie, note)).status, 204);
    assert.equal((await request(studentPath + "/messages", student.cookie, note)).status, 204);
    assert.equal((await request(staffPath + "/messages", winner.cookie, {
      roomId, body: "ข้อความทดสอบจากผู้เชี่ยวชาญ", clientMessageId: nonce(),
    })).status, 204);
    const thread = await read(studentPath, student.cookie);
    assert.equal(thread.messages.length, 2);
    assert.deepEqual(thread.messages.map((message: { sequence: number }) => message.sequence), [1, 2]);
    assert.deepEqual(thread.messages.map((message: { author: string }) => message.author), ["STUDENT", "SPECIALIST"]);
    assert.deepEqual(Object.keys(thread.messages[0]).sort(), ["author", "body", "createdAt", "sequence"]);
    hideAccounts(thread, student, winner);
    assert.equal((await request(studentPath + `?roomId=${roomId}&after=0&before=4`, student.cookie)).status, 400);

    const extraMessages = Array.from({ length: 54 }, (_, i) => ({
      roomId, sequence: 3 + i, author: "STUDENT" as const, clientMessageId: nonce(), body: "ข้อความแบ่งหน้า",
    }));
    await prisma.$transaction([
      prisma.openConsultationMessage.createMany({ data: extraMessages }),
      prisma.openConsultationRoom.update({ where: { id: roomId }, data: { lastSequence: extraMessages.at(-1)!.sequence } }),
    ]);
    const tail = await read(studentPath, student.cookie);
    assert.equal(tail.messages.length, 50);
    assert.equal(tail.hasEarlier, true);
    const earlier = await read(studentPath + `?roomId=${roomId}&before=${tail.messages[0].sequence}`, student.cookie);
    assert.equal(earlier.messages.length, 6);
    const newMessages = await read(studentPath + `?roomId=${roomId}&after=${tail.messages[48].sequence}`, student.cookie);
    assert.deepEqual(newMessages.messages, [tail.messages[49]]);
    const idle = await read(studentPath + `?roomId=${roomId}&after=${tail.messages[49].sequence}`, student.cookie);
    assert.deepEqual(idle.messages, []);
    const closeRequestedAt = Date.now();
    assert.equal((await request(staffPath + "/end", winner.cookie, { roomId })).status, 204);
    const readPeerRoom = () => read(studentPath + `?roomId=${roomId}&after=${tail.messages[49].sequence}`, student.cookie);
    const peerClosing = await readPeerRoom();
    const closing = peerClosing.room.closing;
    assert.deepEqual(Object.keys(closing).sort(), ["author", "endsAt", "remainingMs"]);
    assert.equal(closing.author, "SPECIALIST");
    const deadline = Date.parse(closing.endsAt);
    assert.ok(deadline >= closeRequestedAt + 3_500);
    assert.ok(deadline <= Date.now() + 3_500);
    assert.ok(closing.remainingMs > 0 && closing.remainingMs <= 3_500);
    assert.equal(peerClosing.room.peerName, null);
    hideAccounts(peerClosing, student, winner);
    assert.equal((await read(staffPath, winner.cookie)).room, null);
    assert.equal((await request(studentPath + "/end", student.cookie, { roomId })).status, 204);
    assert.equal((await request(staffPath + "/end", denied.cookie, { roomId })).status, 404);
    const afterRetry = (await readPeerRoom()).room.closing;
    assert.equal(afterRetry.author, closing.author);
    assert.equal(afterRetry.endsAt, closing.endsAt);
    assert.ok(afterRetry.remainingMs <= closing.remainingMs);
    assert.equal((await request(studentPath + "/start", student.cookie, { mode: "ANONYMOUS" })).status, 409);
    assert.equal((await request(studentPath + "/messages", student.cookie, { ...note, clientMessageId: nonce() })).status, 404);
    assert.equal(await prisma.openConsultationMessage.count({ where: { roomId } }), 56);
    await sleep(Math.max(0, deadline - Date.now()) + 25);
    assert.equal((await read(studentPath, student.cookie)).room, null);
    assert.equal(await prisma.openConsultationMessage.count({ where: { roomId } }), 0);
    assert.equal((await read(staffPath, winner.cookie)).room, null);
    assert.equal(await prisma.trafficLog.count({ where: { path: { contains: "/consultation-room" }, actorUserId: { in: users } } }), 0);

    // ทุกรายการอยู่ใน Audit Log แต่ห้องไม่ระบุตัวตนไม่บอกว่านักศึกษาคือใคร ห้องไหน หรือเวลาที่แน่นอน
    const roomAudits = () => prisma.auditLog.findMany({ where: { entityType: "OpenConsultationRoom", id: { notIn: earlierAudits } } });
    const anonymousAudits = (await roomAudits()).filter((row) => row.description?.includes("mode=ANONYMOUS"));
    assert.deepEqual(anonymousAudits.map(({ action }) => action).sort(), [
      "consultation-room.claim", "consultation-room.end", "consultation-room.message", "consultation-room.message", "consultation-room.start",
    ]);
    for (const row of anonymousAudits) {
      assert.equal(row.actorUserId, row.description?.includes("side=SPECIALIST") ? winner.id : null);
      assert.deepEqual([row.entityId, row.ipAddress, row.createdAt.getTime() % 3_600_000], [null, null, 0]);
      assert.doesNotMatch(row.description ?? "", /reqId/);
    }
    hideAccounts(anonymousAudits, student);
    assert.equal(JSON.stringify(anonymousAudits).includes(roomId), false);

    assert.equal((await request(studentPath + "/start", other.cookie, { mode: "IDENTIFIED" })).status, 204);
    assert.equal((await request(staffPath, other.cookie)).status, 403);
    const identified = await read(staffPath, winner.cookie);
    assert.equal((await request(staffPath + "/claim", other.cookie, { roomId: identified.nextRoom.id })).status, 403);
    hideAccounts(identified, other, winner);
    assert.equal((await request(staffPath + "/claim", winner.cookie, { roomId: identified.nextRoom.id })).status, 204);
    assert.equal((await read(studentPath, other.cookie)).room.peerName, winner.name);
    assert.equal((await read(staffPath, winner.cookie)).room.peerName, other.name);
    assert.equal((await request(studentPath + "/messages", other.cookie, {
      ...note, roomId: identified.nextRoom.id, clientMessageId: nonce(),
    })).status, 204);
    const identifiedAudits = (await roomAudits()).filter((row) => row.entityId === identified.nextRoom.id);
    assert.deepEqual(identifiedAudits.map(({ action }) => action).sort(), ["consultation-room.claim", "consultation-room.message", "consultation-room.start"]);
    assert.deepEqual(new Set(identifiedAudits.map(({ actorUserId }) => actorUserId)), new Set([other.id, winner.id]));
    assert.equal(JSON.stringify(await roomAudits()).includes("ข้อความทดสอบ"), false);
    const expiry = new Date();
    await prisma.openConsultationRoom.update({ where: { id: identified.nextRoom.id }, data: { expiresAt: expiry } });
    assert.equal((await read(studentPath, other.cookie)).room, null);
    assert.equal((await request(studentPath + "/messages", other.cookie, { ...note, roomId: identified.nextRoom.id })).status, 404);
    assert.ok(await purgeExpiredOpenConsultations(expiry) >= 1);
    assert.equal(await prisma.openConsultationMessage.count({ where: { roomId: identified.nextRoom.id } }), 0);
    assert.equal((await request(studentPath + "/start", student.cookie, { mode: "ANONYMOUS" })).status, 204);
    const pending = await read(studentPath, student.cookie);
    assert.equal((await request(studentPath + "/end", student.cookie, { roomId: pending.room.id })).status, 204);
    assert.equal((await read(studentPath, student.cookie)).room, null);
    assert.deepEqual(await read(queueStatusPath, winner.cookie), { count: 0 });
    console.log("Open consultation integration passed: roles, ownership, anonymity, paging, closing actor/deadline, immediate queue cancellation, expiry and privacy logs");
  } finally {
    try {
      await prisma.siteSettings.update({ where: { id: SITE_SETTINGS_ID }, data: { chatEnabled, chatDays, chatStart, chatEnd } });
      await prisma.auditLog.deleteMany({ where: { entityType: "OpenConsultationRoom", id: { notIn: earlierAudits } } });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
    } finally {
      await new Promise<void>((resolve, reject) => http.close((error) => error ? reject(error) : resolve()));
      await prisma.$disconnect();
    }
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
