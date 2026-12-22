import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConsultationRequestStatus } from "@prisma/client";
import {
  buildConsultationRescheduleNotice,
  formatConsultationDateTime,
  validateConsultationReschedule,
} from "./consultation-reschedule";

describe("validateConsultationReschedule", () => {
  const now = new Date("2026-12-22T09:00:00+07:00");
  const futureOld = new Date("2026-12-23T10:00:00+07:00");
  const futureNew = new Date("2026-12-24T14:30:00+07:00");

  it("อนุญาตเมื่อนัดยังเป็น SCHEDULED ในอนาคตและมีการเปลี่ยนเวลา", () => {
    const result = validateConsultationReschedule(
      {
        status: ConsultationRequestStatus.SCHEDULED,
        scheduledAt: futureOld,
        scheduleLocation: "ห้อง 201",
        advisorNote: "นำสมุดบันทึกมาด้วย",
      },
      {
        scheduledAt: futureNew,
        scheduleLocation: "ห้อง 201",
        advisorNote: "นำสมุดบันทึกมาด้วย",
      },
      now
    );

    assert.equal(result, null);
  });

  it("ปฏิเสธด้วย 409 เมื่อเลยเวลานัดหรือถึงเวลานัดแล้ว", () => {
    const pastResult = validateConsultationReschedule(
      {
        status: ConsultationRequestStatus.SCHEDULED,
        scheduledAt: new Date("2026-12-22T08:59:59+07:00"),
        scheduleLocation: "ห้อง 201",
        advisorNote: null,
      },
      {
        scheduledAt: futureNew,
        scheduleLocation: "ห้อง 202",
      },
      now
    );
    assert.deepEqual(pastResult, {
      httpStatus: 409,
      message: "เลื่อนนัดได้ก่อนถึงเวลานัดเท่านั้น",
    });

    const startedNowResult = validateConsultationReschedule(
      {
        status: ConsultationRequestStatus.SCHEDULED,
        scheduledAt: now,
        scheduleLocation: "ห้อง 201",
        advisorNote: null,
      },
      {
        scheduledAt: futureNew,
        scheduleLocation: "ห้อง 202",
      },
      now
    );
    assert.deepEqual(startedNowResult, {
      httpStatus: 409,
      message: "เลื่อนนัดได้ก่อนถึงเวลานัดเท่านั้น",
    });
  });

  it("ปฏิเสธด้วย 409 เมื่อสถานะไม่ใช่ SCHEDULED (AWAITING_OUTCOME / ACCEPTED / CANCELLED)", () => {
    for (const status of [
      ConsultationRequestStatus.AWAITING_OUTCOME,
      ConsultationRequestStatus.ACCEPTED,
      ConsultationRequestStatus.CANCELLED,
      ConsultationRequestStatus.PENDING,
      ConsultationRequestStatus.CLOSED,
    ]) {
      const result = validateConsultationReschedule(
        {
          status,
          scheduledAt: futureOld,
          scheduleLocation: "ห้อง 201",
          advisorNote: null,
        },
        {
          scheduledAt: futureNew,
          scheduleLocation: "ห้อง 202",
        },
        now
      );
      assert.deepEqual(result, {
        httpStatus: 409,
        message: "เลื่อนนัดได้ก่อนถึงเวลานัดเท่านั้น",
      });
    }
  });

  it("ปฏิเสธด้วย 400 เมื่อไม่ได้เปลี่ยนวันเวลา สถานที่ หรือหมายเหตุ", () => {
    const identicalWithNote = validateConsultationReschedule(
      {
        status: ConsultationRequestStatus.SCHEDULED,
        scheduledAt: futureOld,
        scheduleLocation: "ห้อง 201",
        advisorNote: "คุยเรื่องแผนการเรียน",
      },
      {
        scheduledAt: new Date(futureOld.getTime()),
        scheduleLocation: "  ห้อง 201  ",
        advisorNote: " คุยเรื่องแผนการเรียน ",
      },
      now
    );
    assert.deepEqual(identicalWithNote, {
      httpStatus: 400,
      message: "ยังไม่ได้เปลี่ยนวันเวลา สถานที่ หรือหมายเหตุ",
    });

    const identicalEmptyNote = validateConsultationReschedule(
      {
        status: ConsultationRequestStatus.SCHEDULED,
        scheduledAt: futureOld,
        scheduleLocation: "ห้อง 201",
        advisorNote: null,
      },
      {
        scheduledAt: new Date(futureOld.getTime()),
        scheduleLocation: "ห้อง 201",
        advisorNote: "   ",
      },
      now
    );
    assert.deepEqual(identicalEmptyNote, {
      httpStatus: 400,
      message: "ยังไม่ได้เปลี่ยนวันเวลา สถานที่ หรือหมายเหตุ",
    });
  });

  it("อนุญาตเมื่อเปลี่ยนเฉพาะสถานที่หรือเฉพาะหมายเหตุ", () => {
    const locationChanged = validateConsultationReschedule(
      {
        status: ConsultationRequestStatus.SCHEDULED,
        scheduledAt: futureOld,
        scheduleLocation: "ห้อง 201",
        advisorNote: null,
      },
      {
        scheduledAt: new Date(futureOld.getTime()),
        scheduleLocation: "ห้อง 305",
        advisorNote: undefined,
      },
      now
    );
    assert.equal(locationChanged, null);

    const noteChanged = validateConsultationReschedule(
      {
        status: ConsultationRequestStatus.SCHEDULED,
        scheduledAt: futureOld,
        scheduleLocation: "ห้อง 201",
        advisorNote: null,
      },
      {
        scheduledAt: new Date(futureOld.getTime()),
        scheduleLocation: "ห้อง 201",
        advisorNote: "ขอเลื่อนหัวข้อเล็กน้อย",
      },
      now
    );
    assert.equal(noteChanged, null);
  });
});

describe("buildConsultationRescheduleNotice", () => {
  const oldTime = new Date("2026-12-23T10:00:00+07:00");
  const newTime = new Date("2026-12-24T14:30:00+07:00");

  it("สร้างข้อความเลื่อนนัดเมื่อเวลาเปลี่ยน", () => {
    const notice = buildConsultationRescheduleNotice({
      topic: "วางแผนลงทะเบียนเรียน",
      previousScheduledAt: oldTime,
      nextScheduledAt: newTime,
      scheduleLocation: "ห้องพักอาจารย์ 302",
    });

    const oldWhen = formatConsultationDateTime(oldTime);
    const newWhen = formatConsultationDateTime(newTime);
    assert.equal(notice.label, "เลื่อนนัดแล้ว");
    assert.equal(notice.title, "อัปเดตคำขอปรึกษา: เลื่อนนัดแล้ว");
    assert.equal(
      notice.message,
      `วางแผนลงทะเบียนเรียน — ย้ายจาก ${oldWhen} เป็น ${newWhen} · ห้องพักอาจารย์ 302`
    );
  });

  it("สร้างข้อความแก้ไขรายละเอียดนัดเมื่อเปลี่ยนเฉพาะสถานที่หรือหมายเหตุ", () => {
    const notice = buildConsultationRescheduleNotice({
      topic: "วางแผนลงทะเบียนเรียน",
      previousScheduledAt: oldTime,
      nextScheduledAt: new Date(oldTime.getTime()),
      scheduleLocation: "Google Meet",
    });

    const when = formatConsultationDateTime(oldTime);
    assert.equal(notice.label, "แก้ไขรายละเอียดนัด");
    assert.equal(notice.title, "อัปเดตคำขอปรึกษา: แก้ไขรายละเอียดนัด");
    assert.equal(
      notice.message,
      `วางแผนลงทะเบียนเรียน — ${when} · Google Meet`
    );
  });
});
