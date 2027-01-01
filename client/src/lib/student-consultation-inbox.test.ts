import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildUpcomingAppointmentPreview,
  countStudentActionQueue,
  countStudentDashboardActions,
  getAppointmentMeetingUrl,
  hasOpenStudentConsultation,
  isAwaitingStudentResponse,
  isConsultationRescheduling,
  isUpcomingStudentConsultation,
  listAwaitingStudentResponses,
  listUpcomingConsultations,
  resolveAppointmentLocation,
  resolveStudentHomePendingRequest,
  sanitizeStudentFacingNote,
} from "./student-consultation-inbox";
import type { StudentConsultationRequest } from "./student-dashboard";

describe("getAppointmentMeetingUrl", () => {
  it("ใช้ลิงก์ HTTPS ที่บันทึกในนัดหมาย", () => {
    assert.equal(getAppointmentMeetingUrl(" https://meet.example.test/room?key=abc "), "https://meet.example.test/room?key=abc");
  });

  it("แสดงสถานที่ ข้อความ และ URL ที่ไม่ปลอดภัยเป็นข้อความตามเดิม", () => {
    for (const value of [undefined, "ห้อง 101", "พบกันที่ https://example.test/room", "javascript:void(0)", "http://example.test", "https://", "https://example.test@other.test/room"]) {
      assert.equal(getAppointmentMeetingUrl(value), null);
    }
  });
});

function baseRequest(
  overrides: Partial<StudentConsultationRequest> & Pick<StudentConsultationRequest, "id" | "status">
): StudentConsultationRequest {
  return {
    topic: "สุขภาพใจและความเครียด",
    preferredChannel: "ONLINE",
    preferredChannelLabel: "ออนไลน์",
    note: null,
    advisorNote: null,
    scheduledAt: null,
    scheduleLocation: null,
    acceptedAt: null,
    closedAt: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    alertId: null,
    teacher: {
      id: "t1",
      name: "อ.ดร. สุภาวดี",
      employeeId: "ADV-TEST-001",
      image: null,
      initials: "สท",
      roleLabels: ["อาจารย์ที่ปรึกษา"],
      isAssignedAdvisor: true,
    },
    latestPendingOffer: null,
    ...overrides,
  };
}

describe("student-consultation-inbox", () => {
  it("จับข้อเสนอที่รอให้นักศึกษาตอบ", () => {
    assert.equal(
      isAwaitingStudentResponse(
        baseRequest({
          id: "a",
          status: "ACCEPTED",
          latestPendingOffer: {
            id: "o1",
            proposedAt: "2026-11-05T10:00:00.000Z",
            location: "ห้อง A",
            note: null,
            status: "PENDING",
            createdAt: "2026-11-02T00:00:00.000Z",
            proposedById: "ad",
            proposedByName: "อาจารย์",
            proposedByRole: "ADVISOR",
            waitingOn: "STUDENT",
          },
        })
      ),
      true
    );
    assert.equal(
      isAwaitingStudentResponse(
        baseRequest({
          id: "b",
          status: "ACCEPTED",
          latestPendingOffer: {
            id: "o2",
            proposedAt: "2026-11-05T10:00:00.000Z",
            location: "ห้อง A",
            note: null,
            status: "PENDING",
            createdAt: "2026-11-02T00:00:00.000Z",
            proposedById: "st",
            proposedByName: "นักศึกษา",
            proposedByRole: "STUDENT",
            waitingOn: "ADVISOR",
          },
        })
      ),
      false
    );
  });

  it("แสดงคำเตือนนัดเดิมเฉพาะเมื่อมีข้อเสนอใหม่และเคยยืนยันนัดแล้ว", () => {
    const pending = {
      id: "new", proposedAt: "2026-11-05T10:00:00.000Z", location: "ห้อง A", note: null,
      status: "PENDING", createdAt: "2026-11-02T00:00:00.000Z",
      proposedById: "ad", proposedByName: "อาจารย์", proposedByRole: "ADVISOR", waitingOn: "STUDENT",
    } as const;
    const initial = baseRequest({ id: "a", status: "ACCEPTED", latestPendingOffer: pending });
    const previous = { ...pending, id: "old", status: "ACCEPTED" as const, waitingOn: null };
    const rescheduling = { ...initial, scheduleOffers: [pending, previous] };

    assert.equal(isConsultationRescheduling(initial), false);
    assert.equal(isConsultationRescheduling({ ...initial, scheduleOffers: [pending, { ...previous, status: "SUPERSEDED" }] }), false);
    assert.equal(isConsultationRescheduling(rescheduling), true);
    assert.equal(isConsultationRescheduling({ ...rescheduling, latestPendingOffer: null }), false);
    assert.equal(isConsultationRescheduling({ ...rescheduling, status: "SCHEDULED", scheduledAt: pending.proposedAt }), false);
  });

  it("เรียงรายการต้องตอบใหม่อยู่ก่อน", () => {
    const listed = listAwaitingStudentResponses([
      baseRequest({
        id: "old",
        status: "ACCEPTED",
        updatedAt: "2026-11-01T00:00:00.000Z",
        latestPendingOffer: {
          id: "o-old",
          proposedAt: "2026-11-05T10:00:00.000Z",
          location: "A",
          note: null,
          status: "PENDING",
          createdAt: "2026-11-01T00:00:00.000Z",
          proposedById: "ad",
          proposedByName: "อาจารย์",
          proposedByRole: "ADVISOR",
          waitingOn: "STUDENT",
        },
      }),
      baseRequest({
        id: "new",
        status: "SCHEDULED",
        updatedAt: "2026-11-03T00:00:00.000Z",
        latestPendingOffer: {
          id: "o-new",
          proposedAt: "2026-11-06T10:00:00.000Z",
          location: "B",
          note: null,
          status: "PENDING",
          createdAt: "2026-11-03T00:00:00.000Z",
          proposedById: "ad",
          proposedByName: "อาจารย์",
          proposedByRole: "ADVISOR",
          waitingOn: "STUDENT",
        },
      }),
      baseRequest({ id: "skip", status: "PENDING" }),
    ]);
    assert.deepEqual(
      listed.map((item) => item.id),
      ["new", "old"]
    );
  });

  it("จับและเรียงนัดใกล้ถึงภายใน 7 วัน", () => {
    const now = new Date("2026-11-04T10:00:00.000Z");
    assert.equal(
      isUpcomingStudentConsultation(
        baseRequest({
          id: "near",
          status: "SCHEDULED",
          scheduledAt: "2026-11-06T10:00:00.000Z",
        }),
        now
      ),
      true
    );
    assert.equal(
      isUpcomingStudentConsultation(
        baseRequest({
          id: "far",
          status: "SCHEDULED",
          scheduledAt: "2026-11-20T10:00:00.000Z",
        }),
        now
      ),
      false
    );

    const listed = listUpcomingConsultations(
      [
        baseRequest({
          id: "later",
          status: "SCHEDULED",
          scheduledAt: "2026-11-08T10:00:00.000Z",
        }),
        baseRequest({
          id: "sooner",
          status: "SCHEDULED",
          scheduledAt: "2026-11-05T10:00:00.000Z",
        }),
      ],
      now
    );
    assert.deepEqual(
      listed.map((item) => item.id),
      ["sooner", "later"]
    );
  });

  it("รวมนัดใกล้ถึงที่ปรึกษา+ผู้เชี่ยวชาญเรียงวันเวลาเหมือนกันทุกหน้า", () => {
    const now = new Date("2026-11-04T10:00:00.000Z");
    const preview = buildUpcomingAppointmentPreview(
      [
        baseRequest({
          id: "consult-later",
          status: "SCHEDULED",
          scheduledAt: "2026-11-08T10:00:00.000Z",
        }),
        baseRequest({
          id: "consult-soon",
          status: "SCHEDULED",
          scheduledAt: "2026-11-06T10:00:00.000Z",
        }),
      ],
      [
        {
          id: "mh-mid",
          scheduledAt: "2026-11-07T10:00:00.000Z",
          location: "ศูนย์ให้คำปรึกษา",
          providerName: "ทีมสุขภาพจิต",
        },
      ],
      now,
      3
    );
    assert.equal(preview.total, 3);
    assert.deepEqual(
      preview.items.map((item) => (item.kind === "mh" ? item.appointment.id : item.request.id)),
      ["consult-soon", "mh-mid", "consult-later"]
    );

    const counts = countStudentDashboardActions(
      [
        baseRequest({
          id: "consult-soon",
          status: "SCHEDULED",
          scheduledAt: "2026-11-06T10:00:00.000Z",
        }),
      ],
      [{ scheduledAt: "2026-11-07T10:00:00.000Z" }],
      now
    );
    assert.equal(counts.upcoming, 2);
  });

  it("นับคิวงานแบบ actionable ไม่ใช่ทุกสถานะที่ยังไม่ปิด", () => {
    const now = new Date("2026-11-04T10:00:00.000Z");
    const counts = countStudentActionQueue(
      [
        baseRequest({ id: "pending", status: "PENDING" }),
        baseRequest({
          id: "need-reply",
          status: "ACCEPTED",
          latestPendingOffer: {
            id: "o1",
            proposedAt: "2026-11-05T10:00:00.000Z",
            location: "A",
            note: null,
            status: "PENDING",
            createdAt: "2026-11-02T00:00:00.000Z",
            proposedById: "ad",
            proposedByName: "อาจารย์",
            proposedByRole: "ADVISOR",
            waitingOn: "STUDENT",
          },
        }),
        baseRequest({
          id: "upcoming",
          status: "SCHEDULED",
          scheduledAt: "2026-11-06T10:00:00.000Z",
          scheduleLocation: "ห้อง 2",
        }),
        baseRequest({
          id: "old-scheduled",
          status: "SCHEDULED",
          scheduledAt: "2026-10-01T10:00:00.000Z",
        }),
        baseRequest({ id: "closed", status: "CLOSED" }),
      ],
      now
    );
    assert.deepEqual(counts, { awaitingStudent: 1, waitingAdvisor: 1, upcoming: 1 });
  });

  it("เลือกสถานที่นัดและซ่อน DEMO-APPT จากโน้ต", () => {
    assert.equal(
      resolveAppointmentLocation(
        baseRequest({
          id: "loc",
          status: "SCHEDULED",
          scheduleLocation: "ห้องที่ปรึกษาชั้น 2",
          preferredChannelLabel: "ออนไลน์",
        })
      ),
      "ห้องที่ปรึกษาชั้น 2"
    );
    assert.equal(
      sanitizeStudentFacingNote("[DEMO-APPT] นัดยืนยันแล้ว — การ์ด «นัดหมายแล้ว»"),
      null
    );
    assert.equal(
      sanitizeStudentFacingNote("รายละเอียดจริง\n[DEMO-APPT] ซ่อนบรรทัดนี้"),
      "รายละเอียดจริง"
    );
  });

  it("ตรวจคำขอเปิดทีละรอบ", () => {
    assert.equal(
      hasOpenStudentConsultation([
        baseRequest({ id: "closed", status: "CLOSED" }),
        baseRequest({ id: "open", status: "SCHEDULED" }),
      ]),
      true
    );
    assert.equal(
      hasOpenStudentConsultation([baseRequest({ id: "only-closed", status: "CLOSED" })]),
      false
    );
    assert.equal(
      hasOpenStudentConsultation([
        baseRequest({ id: "legacy", status: "CANCEL_REQUESTED" }),
        baseRequest({ id: "past", status: "AWAITING_OUTCOME" }),
      ]),
      false
    );
    assert.equal(
      hasOpenStudentConsultation([baseRequest({ id: "cancelled", status: "CANCELLED" })]),
      false
    );
  });

  it("สรุปคำขอปรึกษาที่ยังไม่มีนัดยืนยันสำหรับหน้าแรกนักศึกษา", () => {
    assert.deepEqual(
      resolveStudentHomePendingRequest({
        consultationRequests: [baseRequest({ id: "req-1", status: "PENDING" })],
      }),
      {
        kind: "advisor",
        recipientName: "อ.ดร. สุภาวดี",
        summaryText: "ส่งคำขอถึง อ.ดร. สุภาวดี แล้ว",
        statusLabel: "รออาจารย์รับคำขอ",
        badgeClassName: "bg-slate-600 text-white",
      }
    );

    assert.equal(
      resolveStudentHomePendingRequest({
        consultationRequests: [baseRequest({ id: "req-2", status: "ACCEPTED" })],
      })?.statusLabel,
      "อาจารย์รับคำขอแล้ว"
    );

    assert.equal(
      resolveStudentHomePendingRequest({
        consultationRequests: [
          baseRequest({
            id: "req-scheduled",
            status: "SCHEDULED",
            scheduledAt: "2026-12-25T09:00:00.000Z",
          }),
        ],
      }),
      null
    );

    assert.deepEqual(
      resolveStudentHomePendingRequest({
        openCounselingReferral: {
          status: "PENDING",
          provider: { id: "sp-1", name: "นักจิตวิทยา สมใจ" },
        },
        mentalHealthAppointments: [],
      }),
      {
        kind: "specialist",
        recipientName: "นักจิตวิทยา สมใจ",
        summaryText: "ส่งคำขอถึง นักจิตวิทยา สมใจ แล้ว",
        statusLabel: "รอผู้เชี่ยวชาญตอบรับ",
        badgeClassName: "bg-slate-600 text-white",
      }
    );

    const sent = { provider: null, sentBy: { id: "adv", name: "อาจารย์ ก" } };
    assert.deepEqual(
      (["PENDING", "ACCEPTED"] as const).map((status) => resolveStudentHomePendingRequest({ openCounselingReferral: { ...sent, status } }))
        .map((row) => [row?.summaryText, row?.statusLabel]),
      [["อาจารย์ ก ส่งเรื่องให้ทีมสุขภาพจิตช่วยดูแลคุณ", "รอผู้เชี่ยวชาญรับดูแล"], ["อาจารย์ ก ส่งเรื่องให้ทีมสุขภาพจิตช่วยดูแลคุณ", "ผู้เชี่ยวชาญรับดูแลแล้ว"]],
    );
    assert.equal(resolveStudentHomePendingRequest({
      openCounselingReferral: { status: "ACCEPTED", provider: { id: "sp", name: "ผู้เชี่ยวชาญ ข" }, sentBy: { id: "sp", name: "ผู้เชี่ยวชาญ ข" } },
    })?.summaryText, "ผู้เชี่ยวชาญ ข ดูแลคุณอยู่");

    assert.equal(
      resolveStudentHomePendingRequest({
        openCounselingReferral: {
          status: "PENDING",
          provider: null,
          openedToTeamAt: "2026-12-20T10:00:00.000Z",
        },
      })?.statusLabel,
      "เปิดให้ทีมรับแล้ว"
    );

    assert.equal(
      resolveStudentHomePendingRequest({
        openCounselingReferral: {
          status: "ACCEPTED",
          provider: { id: "sp-1", name: "นักจิตวิทยา สมใจ" },
        },
        mentalHealthAppointments: [
          {
            id: "mh-1",
            scheduledAt: "2026-12-26T10:00:00.000Z",
          },
        ],
      }),
      null
    );
  });
});
