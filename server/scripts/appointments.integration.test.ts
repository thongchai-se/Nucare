import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { Role, type Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

test("นักศึกษายกเลิกนัดผู้เชี่ยวชาญทีละครั้ง และได้รับเตือนก่อนวันนัดหนึ่งครั้ง", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { remindUpcomingAppointments } = await import("../src/lib/appointment-reminder");
  const { getAsiaBangkokDayStart } = await import("../src/lib/appointment-lifecycle");
  const { splitScheduledAt } = await import("../src/lib/mental-health-appointments");
  const server = app.listen(0, "127.0.0.1");
  const ids: string[] = [];
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      await prisma.$transaction([
        prisma.mentalHealthAppointment.deleteMany({ where: { studentId: { in: ids } } }),
        prisma.consultationRequest.deleteMany({ where: { studentId: { in: ids } } }),
        prisma.caseReferral.deleteMany({ where: { studentId: { in: ids } } }),
        prisma.auditLog.deleteMany({ where: { actorUserId: { in: ids } } }),
        prisma.trafficLog.deleteMany({ where: { actorUserId: { in: ids } } }),
        prisma.user.deleteMany({ where: { id: { in: ids } } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const password = randomUUID();
  const hash = await bcrypt.hash(password, 4);
  const create = async (name: string, data: Partial<Prisma.UserUncheckedCreateInput> = {}) => {
    const user = await prisma.user.create({ data: {
      name, email: `${randomUUID()}@example.invalid`, password: hash, role: Role.STUDENT, ...data,
    } });
    ids.push(user.id);
    return user;
  };
  const login = async (email: string | null) => {
    const response = await fetch(`${origin}/api/auth/login`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: email, password: await fixturePassword(email, password) }),
    });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  };
  const cancel = (cookie: string, id: string) => fetch(`${origin}/api/student/mental-health-appointments/${id}/cancel`, {
    method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: "{}",
  });

  const student = await create("Synthetic student");
  const other = await create("Synthetic other");
  const inactive = await create("Synthetic inactive", { isActive: false });
  const specialist = await create("Synthetic specialist", { role: Role.MENTAL_HEALTH });
  const teacher = await create("Synthetic teacher", { role: Role.ADVISOR });
  const referral = await prisma.caseReferral.create({ data: {
    studentId: student.id, advisorId: teacher.id, target: "COUNSELING_CENTER", reason: "Synthetic", status: "ACCEPTED", acceptedByUserId: specialist.id,
  } });
  const book = (studentId: string, scheduledAt: Date, data: Partial<Prisma.MentalHealthAppointmentUncheckedCreateInput> = {}) =>
    prisma.mentalHealthAppointment.create({ data: {
      studentId, mentalHealthUserId: specialist.id, scheduledAt, location: "Synthetic room", ...data,
    } });
  const [studentCookie, otherCookie, specialistCookie] = await Promise.all([student, other, specialist].map(({ email }) => login(email)));

  // ยกเลิกทีละนัดในเคสที่อาจารย์ส่งต่อ เคสยังเปิดอยู่
  const soon = new Date(Date.now() + 3 * 86_400_000);
  const appointment = await book(student.id, soon, { referralId: referral.id });
  assert.equal((await cancel("", appointment.id)).status, 401);
  assert.equal((await cancel(otherCookie, appointment.id)).status, 404);
  assert.deepEqual((await Promise.all([cancel(studentCookie, appointment.id), cancel(studentCookie, appointment.id)])).map(({ status }) => status).sort(), [200, 404]);
  assert.equal((await prisma.mentalHealthAppointment.findUniqueOrThrow({ where: { id: appointment.id } })).status, "CANCELLED");
  assert.equal((await prisma.caseReferral.findUniqueOrThrow({ where: { id: referral.id } })).status, "ACCEPTED");
  const dashboard = await (await fetch(`${origin}/api/mental-health/dashboard`, { headers: { cookie: specialistCookie } })).json();
  const notices = dashboard.alerts.filter((item: { sourceId: string }) => item.sourceId === appointment.id);
  assert.equal(notices.length, 1);
  assert.match(notices[0].message, /^Synthetic student ยกเลิกนัด/);
  // เลยเวลานัดแล้วต้องให้ผู้เชี่ยวชาญบันทึกผลแทน
  const started = await book(student.id, new Date(Date.now() - 1000));
  assert.equal((await cancel(studentCookie, started.id)).status, 404);

  // เตือนก่อนวันนัด ใช้วันในอนาคตเพื่อไม่ให้ชนกับแจ้งเตือนที่เพิ่งสร้าง
  const base = getAsiaBangkokDayStart(new Date(Date.now() + 10 * 86_400_000)).getTime();
  const at = (day: number, hour: number) => new Date(base + day * 86_400_000 + hour * 3_600_000);
  const tomorrow = await book(student.id, at(1, 14));
  const consult = await prisma.consultationRequest.create({ data: {
    studentId: other.id, teacherId: teacher.id, topic: "Synthetic", status: "SCHEDULED", scheduledAt: at(1, 9), scheduleLocation: "Synthetic office",
  } });
  const skipped = [
    await book(student.id, at(0, 15)), await book(student.id, at(2, 0)), await book(inactive.id, at(1, 10)),
    await book(student.id, at(1, 11), { status: "CANCELLED" }),
  ];
  const reminders = () => prisma.alert.findMany({ where: { title: "ใกล้ถึงวันนัดหมาย", recipientUserId: { in: ids } } });
  await remindUpcomingAppointments(at(0, 7));
  assert.equal((await reminders()).length, 0);
  await Promise.all([remindUpcomingAppointments(at(0, 8)), remindUpcomingAppointments(at(0, 8))]);
  const sent = await reminders();
  // alert.createdAt ใช้เวลาจริงของฐานข้อมูล จึงตรวจความซ้ำด้วยเวลาจริงในช่วงล่าง
  assert.deepEqual([...new Set(sent.map(({ sourceId }) => sourceId))].sort(), [tomorrow.id, consult.id].sort());
  assert.ok(sent.every(({ sourceId }) => !skipped.some(({ id }) => id === sourceId)));
  assert.match(sent.find(({ sourceId }) => sourceId === consult.id)?.message ?? "", /กับ Synthetic teacher · Synthetic office$/);
  const updates = await (await fetch(`${origin}/api/alerts/student-updates`, { headers: { cookie: studentCookie } })).json();
  assert.ok(updates.updates.some((item: { title: string }) => item.title === "ใกล้ถึงวันนัดหมาย"));
  assert.equal((await cancel(studentCookie, tomorrow.id)).status, 200);
  assert.equal(await prisma.alert.count({ where: { recipientUserId: student.id, sourceId: tomorrow.id, status: "OPEN" } }), 0);

  // นัดผู้เชี่ยวชาญทับเวลาที่นักศึกษานัดอาจารย์ไว้ไม่ได้ และข้อความไม่บอกว่าเป็นนัดอะไร
  const teacherCookie = await login(teacher.email);
  const teacherSlot = await prisma.consultationRequest.create({ data: {
    studentId: student.id, teacherId: teacher.id, topic: "Synthetic", status: "SCHEDULED", scheduledAt: at(5, 10), scheduleLocation: "Synthetic office",
  } });
  const schedule = async (time: Date) => {
    const response = await fetch(`${origin}/api/mental-health/appointments`, {
      method: "POST", headers: { cookie: specialistCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ referralId: referral.id, studentId: student.id, ...splitScheduledAt(time), location: "Synthetic room" }),
    });
    return [response.status, (await response.json()).message as string] as const;
  };
  for (const hour of [9.5, 10, 10.75]) assert.deepEqual(await schedule(at(5, hour)), [409, "นักศึกษามีนัดอื่นในช่วงเวลานี้ กรุณาเลือกเวลาที่ห่างกันอย่างน้อย 1 ชั่วโมง"]);
  assert.equal((await schedule(at(5, 11)))[0], 201);

  // ผู้เชี่ยวชาญเลื่อนนัดของตนเอง: ขยับใกล้เวลาเดิมได้ แต่ทับนัดอื่นของนักศึกษาหรือเลื่อนนัดของคนอื่นไม่ได้
  const own = await prisma.mentalHealthAppointment.findFirstOrThrow({ where: { studentId: student.id, scheduledAt: at(5, 11), status: "SCHEDULED" } });
  const moveOwn = async (cookie: string, time: Date, id = own.id) => {
    const response = await fetch(`${origin}/api/mental-health/appointments/${id}/schedule`, {
      method: "PATCH", headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ ...splitScheduledAt(time), location: "Synthetic room 2" }),
    });
    return response.status;
  };
  assert.equal(await moveOwn(specialistCookie, at(5, 11.5)), 200);
  const movedNotice = await prisma.alert.findFirstOrThrow({ where: { recipientUserId: student.id, sourceId: own.id, title: "ทีมสุขภาพจิตเลื่อนนัดของคุณ" } });
  assert.match(movedNotice.message, /Synthetic room 2/);
  assert.equal(await moveOwn(specialistCookie, at(5, 10.5)), 409);
  assert.equal(await moveOwn(studentCookie, at(5, 12)), 403);
  assert.equal(await moveOwn(specialistCookie, at(5, 12), tomorrow.id), 409);
  assert.equal(await moveOwn(specialistCookie, new Date(Date.now() - 86_400_000)), 400);
  assert.equal(await moveOwn(specialistCookie, at(5, 11)), 200);

  // อาจารย์เลื่อนมาทับนัดผู้เชี่ยวชาญ: บอกเฉพาะนักศึกษา อาจารย์ไม่รู้ว่ามีนัดอื่น
  const moveTeacherSlot = async (time: Date) => {
    const response = await fetch(`${origin}/api/advisor/consultation-requests/${teacherSlot.id}`, {
      method: "PATCH", headers: { cookie: teacherCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "SCHEDULED", reschedule: true, scheduledAt: time.toISOString(), scheduleLocation: "Synthetic office" }),
    });
    const body = await response.text();
    assert.equal(response.status, 200, body);
    assert.ok(!body.includes("นัดอื่น"));
    const notice = await prisma.alert.findFirstOrThrow({ where: { recipientUserId: student.id, sourceId: teacherSlot.id, status: "OPEN" } });
    return notice.message.includes("เวลานี้ใกล้กับนัดอื่นของคุณ");
  };
  assert.equal(await moveTeacherSlot(at(5, 11.5)), true);
  assert.equal(await moveTeacherSlot(at(5, 13)), false);

  // เวลาจริง: รันซ้ำและรันพร้อมกันได้แจ้งเตือนเดียว และข้ามนัดที่เพิ่งแจ้งวันนี้
  const today = getAsiaBangkokDayStart().getTime();
  const noon = new Date(today + 12 * 3_600_000);
  const real = await book(other.id, new Date(today + 86_400_000 + 10 * 3_600_000));
  const justBooked = await book(other.id, new Date(today + 86_400_000 + 13 * 3_600_000));
  await prisma.alert.create({ data: {
    recipientUserId: other.id, type: "ADVISOR_FOLLOW_UP", title: "Synthetic booking", message: "Synthetic", sourceType: "MentalHealthAppointment", sourceId: justBooked.id,
  } });
  await Promise.all([remindUpcomingAppointments(noon), remindUpcomingAppointments(noon)]);
  await remindUpcomingAppointments(noon);
  assert.equal(await prisma.alert.count({ where: { sourceId: real.id } }), 1);
  assert.equal(await prisma.alert.count({ where: { sourceId: justBooked.id } }), 1);
});
