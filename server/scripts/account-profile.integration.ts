import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { normalizePersonNameForRole } from "../src/lib/name-prefix";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

/** ทดสอบการบันทึกรูปและคำนำหน้าชื่อของบัญชีตัวอย่างผ่าน API บนฐานแยก */
async function main() {
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.AUTH_RATE_LIMIT_MAX = "50";
  process.env.API_WRITE_RATE_LIMIT_MAX = "200";
  process.env.EMAIL_PROVIDER = "console";
  const uploadRoot = await mkdtemp(path.join(tmpdir(), "nucare-profile-test-"));
  process.env.UPLOADS_DIR = uploadRoot;

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const http = app.listen(0, "127.0.0.1");
  const userIds: string[] = [];
  try {
    await once(http, "listening");
    const address = http.address();
    assert.ok(address && typeof address !== "string");
    const origin = `http://127.0.0.1:${address.port}`;
    const password = "Synthetic-only-account-profile";
    const passwordHash = await bcrypt.hash(password, 4);
    const profilePath = "/api/auth/profile";
    const images = await Promise.all(["male", "female"].map((variant) =>
      readFile(path.resolve(__dirname, `../../client/public/student-chat/persona-peer-${variant}-editorial.webp`))));
    const imageDataUrl = (index: number) => `data:image/webp;base64,${images[index].toString("base64")}`;
    const request = async (expected: number, url: string, cookie = "", changes?: unknown, method = changes === undefined ? "GET" : "PATCH") => {
      const response = await fetch(origin + url, {
        method, headers: { cookie, "Content-Type": "application/json" },
        body: changes === undefined ? undefined : JSON.stringify(changes),
      });
      assert.equal(response.status, expected, `${method} ${url} returned ${response.status}`);
      return response;
    };
    const login = async (role: Role, name: string, additionalRoles: Role[] = [], studentId?: string) => {
      const email = `${randomUUID()}@profile.test.invalid`;
      const user = await prisma.user.create({
        data: { role, name, additionalRoles, studentId, email, password: passwordHash, phone: "020000000" },
      });
      userIds.push(user.id);
      const session = await request(200, "/api/auth/login", "", { identifier: email, password: await fixturePassword(email, password) }, "POST");
      const cookie = session.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
      return { id: user.id, email, cookie };
    };
    const staffFixtures = [
      { name: "ที่ปรึกษาหนึ่ง", role: Role.ADVISOR, additionalRoles: [] },
      { name: "ที่ปรึกษาสอง", role: Role.ADVISOR, additionalRoles: [] },
      { name: "ผู้เชี่ยวชาญ", role: Role.MENTAL_HEALTH, additionalRoles: [] },
      { name: "งานพัฒนานักศึกษา", role: Role.STUDENT_DEVELOPMENT, additionalRoles: [] },
      { name: "ผู้บริหาร", role: Role.EXECUTIVE, additionalRoles: [Role.ADVISOR] },
      { name: "แอดมินที่เป็นที่ปรึกษา ตัวอย่าง", role: Role.ADMIN, additionalRoles: [Role.ADVISOR, Role.MENTAL_HEALTH] },
      { name: "อาจารย์ผู้สอนเดิม ตัวอย่าง", role: Role.INSTRUCTOR, additionalRoles: [] },
    ];
    const titles = ["อ.ดร.", "ร.ศ.ดร.", "นาย", "นางสาว", "ผ.ศ.ดร.", "ดร.", "ศ.ดร."];
    const staff = [];
    for (const [index, fixture] of staffFixtures.entries()) {
      const title = titles[index % titles.length];
      const name = normalizePersonNameForRole(`${title} ทดสอบ ${fixture.name}`, fixture.role);
      const account = await login(fixture.role, name, fixture.additionalRoles);
      const before = await (await request(200, profilePath, account.cookie)).json();
      assert.equal(before.phone, null);
      const phone = `08100000${String(index).padStart(2, "0")}`;
      const photo = index % images.length;
      const updated = await (await request(200, profilePath, account.cookie, { phone, imageDataUrl: imageDataUrl(photo) })).json();
      assert.equal(updated.name, name);
      await request(400, profilePath, account.cookie, { name: "ชื่อใหม่ ทดสอบ", phone });
      assert.equal(updated.phone, phone);
      const avatar = await request(200, updated.image, account.cookie);
      assert.match(avatar.headers.get("Content-Type") ?? "", /^image\/webp/);
      assert.match(avatar.headers.get("Cache-Control") ?? "", /no-store/);
      assert.deepEqual(Buffer.from(await avatar.arrayBuffer()), images[photo]);
      staff.push({ ...account, role: fixture.role, ...updated });
    }

    const studentFixture = { studentId: "681100003-3" };
    const student = await login(Role.STUDENT, "นางสาว ตัวอย่าง สาม", [], studentFixture.studentId);
    const studentProfile = await (await request(200, profilePath, student.cookie, {
      imageDataUrl: imageDataUrl(1),
    })).json();
    assert.equal(studentProfile.name, "นางสาว ตัวอย่าง สาม");
    assert.equal(studentProfile.phone, "020000000");
    const replaced = await (await request(200, profilePath, student.cookie, { imageDataUrl: imageDataUrl(0) })).json();
    assert.notEqual(replaced.image, studentProfile.image);
    assert.deepEqual(Buffer.from(await (await request(200, replaced.image, student.cookie)).arrayBuffer()), images[0]);
    const otherStudent = await login(Role.STUDENT, "นาย ตัวอย่าง สี่");
    await request(404, replaced.image, otherStudent.cookie);
    await request(401, replaced.image);
    const admin = await login(Role.ADMIN, "ผู้ดูแลระบบ ตัวอย่าง");
    await request(403, profilePath, admin.cookie);
    await request(403, profilePath, admin.cookie, { name: "แก้ไขไม่ได้" });
    await request(400, profilePath, student.cookie, { name: "นาย เปลี่ยนเอง", imageDataUrl: null });
    await request(400, profilePath, student.cookie, { userId: otherStudent.id, name: "แก้ไขไม่ได้" });
    await request(400, profilePath, student.cookie, { phone: "invalid", imageDataUrl: null });
    await request(200, replaced.image, student.cookie);
    assert.equal((await (await request(200, profilePath, student.cookie)).json()).name, studentProfile.name);
    const studentUpdateUrl = `/api/admin/students/${student.id}`;
    const studentUpdate = {
      studentId: studentFixture.studentId, name: "นายตัวอย่าง สาม", email: student.email,
      studyYear: 2, section: "A", status: "active",
    };
    await request(403, studentUpdateUrl, student.cookie, studentUpdate, "PUT");
    await request(200, studentUpdateUrl, admin.cookie, studentUpdate, "PUT");
    assert.equal((await (await request(200, profilePath, student.cookie)).json()).name, "นาย ตัวอย่าง สาม");

    const advisor = staff.find(({ role }) => role === Role.ADVISOR);
    const otherAdvisor = staff.filter(({ role }) => role === Role.ADVISOR)[1];
    const specialist = staff.find(({ role }) => role === Role.MENTAL_HEALTH);
    assert.ok(advisor && otherAdvisor && specialist);
    const profileFolders = await readdir(path.join(uploadRoot, "profiles"));
    assert.equal(profileFolders.length, staff.length + 1);
    for (const folder of profileFolders) {
      assert.match(folder, /^[a-f0-9]{32}$/);
      const files = await readdir(path.join(uploadRoot, "profiles", folder));
      assert.equal(files.length, 2);
      assert.match(files[0], /^avatar-\d{8}-[a-f0-9]{20}\.webp$/);
      assert.match(files[1], /^profile-\d{8}-[a-f0-9]{20}\.json$/);
    }
    await request(404, advisor.image, student.cookie);
    await prisma.studentAdvisorAssignment.create({ data: { studentId: student.id, advisorId: advisor.id } });
    const providers = await (await request(200, "/api/student/consultation-teachers", student.cookie)).json();
    assert.deepEqual(providers.teachers.map(({ id, name, image, phone }: { id: string; name: string; image: string; phone: string }) => (
      { id, name, image, phone }
    )), [{ id: advisor.id, name: advisor.name, image: advisor.image, phone: advisor.phone }]);
    assert.deepEqual(providers.specialists.find(({ id }: { id: string }) => id === specialist.id), {
      id: specialist.id, name: specialist.name, image: specialist.image, phone: specialist.phone, officeRoom: null,
    });
    // ห้องพักมาจากไฟล์นำเข้าของแอดมิน นักศึกษาในความดูแลเห็น และไฟล์ที่เว้นว่างไม่ลบค่าเดิม
    const importUrl = "/api/admin/staff/import";
    const staffRow = { name: advisor.name, email: advisor.email, roles: ["ADVISOR"] };
    await request(403, importUrl, student.cookie, { rows: [{ ...staffRow, officeRoom: "6329" }] }, "POST");
    await request(400, importUrl, admin.cookie, { rows: [{ ...staffRow, officeRoom: "ก".repeat(121) }] }, "POST");
    for (const officeRoom of ["6329", undefined, ""]) {
      await request(200, importUrl, admin.cookie, { rows: [{ ...staffRow, officeRoom }] }, "POST");
      assert.equal((await (await request(200, profilePath, advisor.cookie)).json()).officeRoom, "6329");
    }
    const withRoom = await (await request(200, "/api/student/consultation-teachers", student.cookie)).json();
    assert.equal(withRoom.teachers[0].officeRoom, "6329");
    // เจ้าของแก้ห้องพักเองได้โดยเบอร์คงเดิม ส่วนนักศึกษาไม่มีช่องนี้
    const ownRoom = await (await request(200, profilePath, advisor.cookie, { officeRoom: " 6504/1 " })).json();
    assert.equal(ownRoom.officeRoom, "6504/1");
    assert.equal(ownRoom.phone, advisor.phone);
    await request(400, profilePath, advisor.cookie, { officeRoom: "ก".repeat(121) });
    await request(400, profilePath, student.cookie, { officeRoom: "9999" });
    const seenRoom = await (await request(200, "/api/student/consultation-teachers", student.cookie)).json();
    assert.equal(seenRoom.teachers[0].officeRoom, "6504/1");
    // แอดมินแก้จากหน้าจัดการบุคลากร ไม่ส่งช่องนี้คงค่าเดิม และส่งค่าว่างเพื่อลบ
    const staffUrl = `/api/admin/users/${advisor.id}`;
    const staffUpdate = { name: advisor.name, email: advisor.email, employeeId: `ROOM-${advisor.id.slice(-8)}`, roles: ["ADVISOR"], status: "active" };
    await request(403, staffUrl, advisor.cookie, { ...staffUpdate, officeRoom: "6330" }, "PUT");
    await request(400, staffUrl, admin.cookie, { ...staffUpdate, officeRoom: "ก".repeat(121) }, "PUT");
    for (const [change, expected] of [[{ officeRoom: "6330" }, "6330"], [{}, "6330"], [{ officeRoom: "" }, null]] as const) {
      const saved = await (await request(200, staffUrl, admin.cookie, { ...staffUpdate, ...change }, "PUT")).json();
      assert.equal(saved.user.officeRoom, expected);
    }
    await request(200, advisor.image, student.cookie);
    await request(200, specialist.image, student.cookie);
    const adminSpecialist = staff.find(({ role }) => role === Role.ADMIN);
    assert.ok(adminSpecialist);
    assert.equal(providers.specialists.find(({ id }: { id: string }) => id === adminSpecialist.id)?.phone, adminSpecialist.phone);
    await request(200, adminSpecialist.image, student.cookie);
    await request(404, otherAdvisor.image, student.cookie);
    await request(404, advisor.image, otherStudent.cookie);
    await request(400, profilePath, advisor.cookie, { imageDataUrl: "data:image/png;base64,AAAA" });
    const cleared = await (await request(200, profilePath, advisor.cookie, { imageDataUrl: null, phone: "" })).json();
    assert.equal(cleared.phone, null);
    assert.equal(cleared.image, null);
    assert.equal((await (await request(200, profilePath, advisor.cookie, { imageDataUrl: null })).json()).image, null);
    await request(404, advisor.image, student.cookie);
    const phoneOnly = await (await request(200, profilePath, advisor.cookie, { phone: "0812345678" })).json();
    assert.equal(phoneOnly.image, null);
    assert.equal(phoneOnly.phone, "0812345678");
    assert.equal((await (await request(200, "/api/auth/session", advisor.cookie)).json()).user.image, null);
    assert.equal((await (await request(200, profilePath, advisor.cookie)).json()).phone, phoneOnly.phone);
    await request(200, `/api/admin/users/${advisor.id}`, admin.cookie, {
      name: "ร.ศ.ดร.ตัวอย่าง บุคลากร", role: "ADVISOR", employeeId: "PROFILE-CHANGE-001",
      email: advisor.email, status: "active",
    }, "PUT");
    const renamedAdvisor = await (await request(200, profilePath, advisor.cookie)).json();
    assert.equal(renamedAdvisor.name, "รศ.ดร. ตัวอย่าง บุคลากร");
    assert.equal(renamedAdvisor.phone, phoneOnly.phone);
    console.log(`Profile updates and uploads passed for ${staff.length} staff accounts and student 3`);
  } finally {
    http.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
    try {
      await prisma.$transaction([
        prisma.auditLog.deleteMany({ where: { actorUserId: { in: userIds } } }),
        prisma.trafficLog.deleteMany({ where: { actorUserId: { in: userIds } } }),
        prisma.studentAdvisorAssignment.deleteMany({ where: { studentId: { in: userIds } } }),
        prisma.user.deleteMany({ where: { id: { in: userIds } } }),
      ]);
    } finally {
      await prisma.$disconnect();
      assert.equal(path.dirname(uploadRoot), path.resolve(tmpdir()));
      await rm(uploadRoot, { recursive: true, force: true });
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
