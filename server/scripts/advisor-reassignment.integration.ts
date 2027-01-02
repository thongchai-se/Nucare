import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

/** ตรวจความต่อเนื่องของคำร้องหลังเปลี่ยนที่ปรึกษาผ่าน API และ PostgreSQL ทดสอบ */
async function main() {
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.AUTH_RATE_LIMIT_MAX = "25";
  process.env.EMAIL_PROVIDER = "console";
  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { HEALTH_DATA_CONSENT_VERSION } = await import("../src/lib/health-data-consent");
  const http = app.listen(0, "127.0.0.1");
  const fixtureIds: string[] = [];

  try {
    await once(http, "listening");
    const address = http.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;
    const temporary = "Synthetic-only-advisor-reassignment";
    const passwordHash = await bcrypt.hash(temporary, 4);
    const request = (path: string, cookie = "", body?: unknown, method = body === undefined ? "GET" : "POST") =>
      fetch(base + path, {
        method,
        headers: { cookie, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const createFixture = async (role: Role) => {
      const user = await prisma.user.create({
        data: { role, name: "Integration fixture", email: `${randomUUID()}@test.invalid`, password: passwordHash },
      });
      fixtureIds.push(user.id);
      return user;
    };
    const login = async (email: string | null) => {
      const response = await request("/api/auth/login", "", { identifier: email, password: await fixturePassword(email, temporary) });
      assert.equal(response.status, 200);
      return { cookies: response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ") };
    };

    const owner = await login((await createFixture(Role.ADMIN)).email);
    const advisor = await createFixture(Role.ADVISOR);
    const advisorSession = await login(advisor.email);
    const newAdvisor = await createFixture(Role.ADVISOR);
    const newAdvisorSession = await login(newAdvisor.email);
    const consultation = { teacherId: advisor.id, topic: "การเรียนและผลการเรียน" };
    const reassignedStudent = await createFixture(Role.STUDENT);
    await prisma.healthDataConsent.create({
      data: { studentId: reassignedStudent.id, version: HEALTH_DATA_CONSENT_VERSION, granted: true },
    });
    const reassignedSession = await login(reassignedStudent.email);
    const assignmentPath = "/api/admin/advisor-assignments";
    const assign = (advisorId: string, studentIds = [reassignedStudent.id]) =>
      request(assignmentPath, owner.cookies, { advisorId, studentIds });
    assert.equal((await assign(advisor.id)).status, 200);

    const studentConsultations = "/api/student/consultation-requests";
    const advisorConsultations = "/api/advisor/consultation-requests";
    const originalNote = "รายละเอียดคำร้องเดิมจากข้อมูลทดสอบ";
    const initialConsultation = await request(studentConsultations, reassignedSession.cookies, {
      ...consultation, note: originalNote,
    });
    assert.equal(initialConsultation.status, 201);
    const originalId: string = (await initialConsultation.json()).request.id;
    const originalPath = `${advisorConsultations}/${originalId}`;
    assert.equal((await request(originalPath, advisorSession.cookies, {
      status: "SCHEDULED", scheduledAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      scheduleLocation: "ห้องทดสอบ",
    }, "PATCH")).status, 200);
    const originalBefore = await prisma.consultationRequest.findUniqueOrThrow({ where: { id: originalId } });

    const changeAdvisor = await request(`/api/admin/users/${reassignedStudent.id}`, owner.cookies, {
      role: "STUDENT", studentId: "995320050-1", name: reassignedStudent.name, email: reassignedStudent.email,
      studyYear: 2, section: "1", status: "active", advisorId: newAdvisor.id, instructorIds: [],
    }, "PUT");
    assert.equal(changeAdvisor.status, 200);
    assert.deepEqual(await prisma.consultationRequest.findUniqueOrThrow({ where: { id: originalId } }), originalBefore);
    const visibleTeachers = await (await request("/api/student/consultation-teachers", reassignedSession.cookies)).json();
    assert.deepEqual(visibleTeachers.teachers.map(({ id }: { id: string }) => id), [newAdvisor.id]);

    const afterReassignment = await (await request("/api/student/dashboard", reassignedSession.cookies)).json();
    assert.equal(afterReassignment.openAdvisorConsultation.id, originalId);
    const originalInDashboard = afterReassignment.consultationRequests.find(({ id }: { id: string }) => id === originalId);
    assert.equal(originalInDashboard.teacher.id, advisor.id);
    assert.equal(originalInDashboard.status, "SCHEDULED");
    assert.equal(originalInDashboard.note, originalNote);
    assert.equal(originalInDashboard.scheduledAt, originalBefore.scheduledAt?.toISOString());

    const originalAdvisorQueue = await (await request(advisorConsultations, advisorSession.cookies)).json();
    const newAdvisorQueue = await (await request(advisorConsultations, newAdvisorSession.cookies)).json();
    assert.ok(originalAdvisorQueue.requests.some(({ id }: { id: string }) => id === originalId));
    assert.ok(!newAdvisorQueue.requests.some(({ id }: { id: string }) => id === originalId));
    assert.equal((await request(originalPath, newAdvisorSession.cookies, { status: "CLOSED" }, "PATCH")).status, 404);
    assert.equal((await request(`/api/advisor/students/${reassignedStudent.id}/history`, advisorSession.cookies)).status, 403);
    const toNewAdvisor = { ...consultation, teacherId: newAdvisor.id };
    const whileOpen = await request(studentConsultations, reassignedSession.cookies, toNewAdvisor);
    assert.equal(whileOpen.status, 409);
    assert.equal((await whileOpen.json()).code, "ACTIVE_CONSULTATION");

    const closedOriginal = await request(originalPath, advisorSession.cookies, { status: "CLOSED" }, "PATCH");
    assert.equal(closedOriginal.status, 200);
    assert.equal((await closedOriginal.json()).request.status, "CLOSED");
    assert.equal((await request(studentConsultations, reassignedSession.cookies, consultation)).status, 404);
    const createAfterClose = await request(studentConsultations, reassignedSession.cookies, toNewAdvisor);
    assert.equal(createAfterClose.status, 201);
    const newId: string = (await createAfterClose.json()).request.id;
    const beforeConcurrentAssignments = await prisma.consultationRequest.findUniqueOrThrow({ where: { id: newId } });

    const concurrentAssignments = await Promise.all([assign(advisor.id), assign(newAdvisor.id)]);
    assert.deepEqual(concurrentAssignments.map(({ status }) => status), [200, 200]);
    const activeAssignments = () => prisma.studentAdvisorAssignment.findMany({
      where: { studentId: reassignedStudent.id, isActive: true },
    });
    const currentAssignments = await activeAssignments();
    assert.equal(currentAssignments.length, 1);
    assert.equal((await assign(advisor.id, [reassignedStudent.id, advisor.id])).status, 400);
    assert.deepEqual(await activeAssignments(), currentAssignments);
    assert.deepEqual(await prisma.consultationRequest.findUniqueOrThrow({ where: { id: newId } }), beforeConcurrentAssignments);
    const reassignedHistory = await (await request(studentConsultations, reassignedSession.cookies)).json();
    assert.deepEqual(reassignedHistory.requests.map((item: { id: string; status: string; teacher: { id: string } }) => ({
      id: item.id, status: item.status, teacherId: item.teacher.id,
    })), [
      { id: newId, status: "PENDING", teacherId: newAdvisor.id },
      { id: originalId, status: "CLOSED", teacherId: advisor.id },
    ]);

  } finally {
    http.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
    try {
      await prisma.$transaction([
        prisma.auditLog.deleteMany({ where: { actorUserId: { in: fixtureIds } } }),
        prisma.trafficLog.deleteMany({ where: { actorUserId: { in: fixtureIds } } }),
        prisma.studentAdvisorAssignment.deleteMany({ where: { studentId: { in: fixtureIds } } }),
        prisma.consultationRequest.deleteMany({ where: { studentId: { in: fixtureIds } } }),
        prisma.user.deleteMany({ where: { id: { in: fixtureIds } } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  }
}

main().then(() => {
  console.log("Advisor reassignment integration passed");
}).catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
