import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import {
  AlertStatus,
  AlertType,
  ConsultationRequestStatus,
  Role,
  type Prisma,
} from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

test("อาจารย์เลื่อนนัดคำขอปรึกษาได้อย่างปลอดภัย ปิดแจ้งเตือนเก่า และกันชนเวลา", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const server = app.listen(0, "127.0.0.1");
  const ids: string[] = [];
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      await prisma.$transaction([
        prisma.consultationRequest.deleteMany({
          where: { OR: [{ studentId: { in: ids } }, { teacherId: { in: ids } }] },
        }),
        prisma.alert.deleteMany({
          where: {
            OR: [
              { recipientUserId: { in: ids } },
              { actorUserId: { in: ids } },
              { studentId: { in: ids } },
            ],
          },
        }),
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

  const createUser = async (
    name: string,
    data: Partial<Prisma.UserUncheckedCreateInput> = {}
  ) => {
    const user = await prisma.user.create({
      data: {
        name,
        email: `${randomUUID()}@example.invalid`,
        password: hash,
        role: Role.STUDENT,
        ...data,
      },
    });
    ids.push(user.id);
    return user;
  };

  const login = async (email: string | null) => {
    const response = await fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: email, password: await fixturePassword(email, password) }),
    });
    assert.equal(response.status, 200);
    return response.headers
      .getSetCookie()
      .map((value) => value.split(";", 1)[0])
      .join("; ");
  };

  const patchConsultation = (
    cookie: string,
    id: string,
    body: Record<string, unknown>
  ) =>
    fetch(`${origin}/api/advisor/consultation-requests/${id}`, {
      method: "PATCH",
      headers: {
        ...(cookie ? { cookie } : {}),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

  const advisor = await createUser("Synthetic advisor", { role: Role.ADVISOR });
  const otherAdvisor = await createUser("Synthetic other advisor", {
    role: Role.ADVISOR,
  });
  const student = await createUser("Synthetic student");
  const otherStudent = await createUser("Synthetic other student");

  const [advisorCookie, otherAdvisorCookie] = await Promise.all([
    login(advisor.email),
    login(otherAdvisor.email),
  ]);

  const now = Date.now();
  const originalAcceptedAt = new Date(now - 3_600_000);
  const initialTime = new Date(now + 4 * 86_400_000);
  const freeTime = new Date(initialTime.getTime() + 3 * 3_600_000);
  const otherAdvisorSlot = new Date(initialTime.getTime() + 8 * 3_600_000);

  const request = await prisma.consultationRequest.create({
    data: {
      studentId: student.id,
      teacherId: advisor.id,
      topic: "วางแผนการเรียน",
      status: ConsultationRequestStatus.SCHEDULED,
      scheduledAt: initialTime,
      scheduleLocation: "ห้องพักอาจารย์ 101",
      advisorNote: "เตรียมผลการเรียน",
      acceptedAt: originalAcceptedAt,
    },
  });

  const olderAlert = await prisma.alert.create({
    data: {
      recipientUserId: student.id,
      actorUserId: advisor.id,
      studentId: student.id,
      type: AlertType.ADVISOR_FOLLOW_UP,
      title: "อัปเดตคำขอปรึกษา: นัดหมายแล้ว",
      message: "วางแผนการเรียน — นัดหมายแล้ว",
      status: AlertStatus.OPEN,
      sourceType: "ConsultationRequest",
      sourceId: request.id,
    },
  });

  // 1) ไม่มีคุกกี้ -> 401
  assert.equal(
    (
      await patchConsultation("", request.id, {
        status: ConsultationRequestStatus.SCHEDULED,
        reschedule: true,
        scheduledAt: freeTime.toISOString(),
        scheduleLocation: "ห้องใหม่ 202",
      })
    ).status,
    401
  );

  // 2) อาจารย์คนอื่น -> 404
  assert.equal(
    (
      await patchConsultation(otherAdvisorCookie, request.id, {
        status: ConsultationRequestStatus.SCHEDULED,
        reschedule: true,
        scheduledAt: freeTime.toISOString(),
        scheduleLocation: "ห้องใหม่ 202",
      })
    ).status,
    404
  );

  // 3) สถานะ SCHEDULED โดยไม่ส่ง reschedule: true -> 409
  const noFlagRes = await patchConsultation(advisorCookie, request.id, {
    status: ConsultationRequestStatus.SCHEDULED,
    scheduledAt: freeTime.toISOString(),
    scheduleLocation: "ห้องใหม่ 202",
  });
  assert.equal(noFlagRes.status, 409);

  // 4) เลื่อนนัดไปเวลาว่าง -> 200, ข้อมูลใน DB อัปเดต, คง id/status/acceptedAt เดิม และปิดแจ้งเตือนเก่า
  const rescheduleRes = await patchConsultation(advisorCookie, request.id, {
    status: ConsultationRequestStatus.SCHEDULED,
    reschedule: true,
    scheduledAt: freeTime.toISOString(),
    scheduleLocation: "ห้องใหม่ 202",
    advisorNote: "เตรียมคำถามมาด้วย",
  });
  assert.equal(rescheduleRes.status, 200);

  const afterReschedule = await prisma.consultationRequest.findUniqueOrThrow({
    where: { id: request.id },
  });
  assert.equal(afterReschedule.id, request.id);
  assert.equal(afterReschedule.status, ConsultationRequestStatus.SCHEDULED);
  assert.equal(afterReschedule.scheduledAt?.getTime(), freeTime.getTime());
  assert.equal(afterReschedule.scheduleLocation, "ห้องใหม่ 202");
  assert.equal(afterReschedule.advisorNote, "เตรียมคำถามมาด้วย");
  assert.equal(
    afterReschedule.acceptedAt?.getTime(),
    originalAcceptedAt.getTime()
  );

  const studentAlerts = await prisma.alert.findMany({
    where: {
      recipientUserId: student.id,
      sourceType: "ConsultationRequest",
      sourceId: request.id,
    },
  });
  const openAlerts = studentAlerts.filter(
    (item) => item.status === AlertStatus.OPEN
  );
  assert.equal(openAlerts.length, 1);
  assert.equal(openAlerts[0].title, "อัปเดตคำขอปรึกษา: เลื่อนนัดแล้ว");
  const closedOldAlert = studentAlerts.find((item) => item.id === olderAlert.id);
  assert.equal(closedOldAlert?.status, AlertStatus.CLOSED);
  assert.ok(closedOldAlert?.closedAt instanceof Date);

  // 5) ชนนัดอื่นของอาจารย์คนเดียวกันในช่วงกันชน 1 ชั่วโมง -> 409 และไม่แก้ไขแถวเดิม
  await prisma.consultationRequest.create({
    data: {
      studentId: otherStudent.id,
      teacherId: advisor.id,
      topic: "นัดอื่นของอาจารย์",
      status: ConsultationRequestStatus.SCHEDULED,
      scheduledAt: otherAdvisorSlot,
      scheduleLocation: "ห้อง 401",
      acceptedAt: originalAcceptedAt,
    },
  });
  const conflictTime = new Date(otherAdvisorSlot.getTime() + 30 * 60_000);
  const conflictRes = await patchConsultation(advisorCookie, request.id, {
    status: ConsultationRequestStatus.SCHEDULED,
    reschedule: true,
    scheduledAt: conflictTime.toISOString(),
    scheduleLocation: "ห้องชน 402",
    advisorNote: "ไม่ควรถูกบันทึก",
  });
  assert.equal(conflictRes.status, 409);
  const afterConflict = await prisma.consultationRequest.findUniqueOrThrow({
    where: { id: request.id },
  });
  assert.equal(afterConflict.scheduledAt?.getTime(), freeTime.getTime());
  assert.equal(afterConflict.scheduleLocation, "ห้องใหม่ 202");
  assert.equal(afterConflict.advisorNote, "เตรียมคำถามมาด้วย");

  // 6) ขยับเวลาห่างจากเวลาเดิมของตัวเอง 15 นาที -> 200 (ไม่ชนกับตัวเอง)
  const shifted15Min = new Date(freeTime.getTime() + 15 * 60_000);
  const shiftRes = await patchConsultation(advisorCookie, request.id, {
    status: ConsultationRequestStatus.SCHEDULED,
    reschedule: true,
    scheduledAt: shifted15Min.toISOString(),
    scheduleLocation: "ห้องใหม่ 202",
    advisorNote: "เตรียมคำถามมาด้วย",
  });
  assert.equal(shiftRes.status, 200);
  const afterShift = await prisma.consultationRequest.findUniqueOrThrow({
    where: { id: request.id },
  });
  assert.equal(afterShift.scheduledAt?.getTime(), shifted15Min.getTime());

  // 7) เวลาใหม่เป็นอดีต -> 400
  const pastNewRes = await patchConsultation(advisorCookie, request.id, {
    status: ConsultationRequestStatus.SCHEDULED,
    reschedule: true,
    scheduledAt: new Date(Date.now() - 60_000).toISOString(),
    scheduleLocation: "ห้องใหม่ 202",
  });
  assert.equal(pastNewRes.status, 400);

  // 8) ค่าเดิมทุกช่อง (เวลา สถานที่ หมายเหตุเหมือนเดิม) -> 400
  const unchangedRes = await patchConsultation(advisorCookie, request.id, {
    status: ConsultationRequestStatus.SCHEDULED,
    reschedule: true,
    scheduledAt: shifted15Min.toISOString(),
    scheduleLocation: "ห้องใหม่ 202",
    advisorNote: "เตรียมคำถามมาด้วย",
  });
  assert.equal(unchangedRes.status, 400);

  // 9) นัดที่ถึงเวลาแล้ว/เลยเวลานัดแล้ว -> 409
  const startedRequest = await prisma.consultationRequest.create({
    data: {
      studentId: student.id,
      teacherId: advisor.id,
      topic: "นัดที่เริ่มแล้ว",
      status: ConsultationRequestStatus.SCHEDULED,
      scheduledAt: new Date(Date.now() - 5_000),
      scheduleLocation: "ห้อง 105",
      acceptedAt: originalAcceptedAt,
    },
  });
  const startedRes = await patchConsultation(advisorCookie, startedRequest.id, {
    status: ConsultationRequestStatus.SCHEDULED,
    reschedule: true,
    scheduledAt: new Date(initialTime.getTime() + 12 * 3_600_000).toISOString(),
    scheduleLocation: "ห้อง 106",
  });
  assert.equal(startedRes.status, 409);

  // 10) เลื่อนนัดพร้อมกันสองคำขอไปยังเวลาคนละช่วง ต้องไม่เกิดแถวที่ค่าปะปนกัน
  const candidateA = {
    scheduledAt: new Date(initialTime.getTime() + 14 * 3_600_000).toISOString(),
    scheduleLocation: "ห้องขนาน A",
    advisorNote: "หมายเหตุ A",
  };
  const candidateB = {
    scheduledAt: new Date(initialTime.getTime() + 16 * 3_600_000).toISOString(),
    scheduleLocation: "ห้องขนาน B",
    advisorNote: "หมายเหตุ B",
  };
  const [parallelA, parallelB] = await Promise.all([
    patchConsultation(advisorCookie, request.id, {
      status: ConsultationRequestStatus.SCHEDULED,
      reschedule: true,
      ...candidateA,
    }),
    patchConsultation(advisorCookie, request.id, {
      status: ConsultationRequestStatus.SCHEDULED,
      reschedule: true,
      ...candidateB,
    }),
  ]);
  const sortedStatuses = [parallelA.status, parallelB.status].sort(
    (left, right) => left - right
  );
  assert.ok(
    (sortedStatuses[0] === 200 && sortedStatuses[1] === 200) ||
      (sortedStatuses[0] === 200 && sortedStatuses[1] === 409),
    `expected [200, 200] or [200, 409], got ${JSON.stringify(sortedStatuses)}`
  );

  const succeededCandidates = [
    ...(parallelA.status === 200 ? [candidateA] : []),
    ...(parallelB.status === 200 ? [candidateB] : []),
  ];
  const finalRow = await prisma.consultationRequest.findUniqueOrThrow({
    where: { id: request.id },
  });
  const matchesOneSucceeded = succeededCandidates.some(
    (candidate) =>
      finalRow.scheduledAt?.toISOString() === candidate.scheduledAt &&
      finalRow.scheduleLocation === candidate.scheduleLocation &&
      finalRow.advisorNote === candidate.advisorNote
  );
  assert.equal(matchesOneSucceeded, true);
});
