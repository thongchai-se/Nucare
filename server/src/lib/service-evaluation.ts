import { Prisma, ServiceEvaluationStatus as Status, type Role } from "@prisma/client";
import { prisma } from "./prisma";
import { summarizeServiceEvaluation } from "./service-evaluation-results";
import { resolveEvaluationStatus } from "./service-evaluation-window";
import type { EvaluationDraft, EvaluationResponse, EvaluationStatusChange } from "../validators/service-evaluation";

const listPageSize = 12;
const commentPageSize = 20;
const responseForm = { id: true, title: true, description: true, questions: true, collectComment: true } as const;
const staffForm = {
  ...responseForm, audienceRoles: true, status: true, opensAt: true, closesAt: true, closedAt: true,
  _count: { select: { responses: true } },
} as const;

/** เงื่อนไขเดียวกันสำหรับช่วงที่นับว่าเปิดรับคำตอบ */
function openEvaluationWhere(now: Date): Prisma.ServiceEvaluationWhereInput {
  return { status: Status.PUBLISHED, opensAt: { lte: now }, OR: [{ closesAt: null }, { closesAt: { gt: now } }] };
}

export class EvaluationError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

/** แสดงแบบประเมินและจำนวนผู้ตอบ โดยผู้บริหารเห็นเฉพาะแบบที่เคยเปิดรับคำตอบแล้ว */
export async function listServiceEvaluations(page: number, includeDrafts: boolean) {
  const now = new Date();
  const where = includeDrafts ? {} : { status: { not: Status.DRAFT }, opensAt: { lte: now } };
  return prisma.$transaction(async (db) => {
    const total = await db.serviceEvaluation.count({ where });
    const currentPage = Math.min(page, Math.max(1, Math.ceil(total / listPageSize)));
    const rows = await db.serviceEvaluation.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (currentPage - 1) * listPageSize,
      take: listPageSize,
      select: { ...staffForm, revision: true },
    });
    const items = rows.map(({ _count, ...row }) => ({
      ...row, status: resolveEvaluationStatus(row, now), responseCount: _count.responses,
    }));
    return { items, total, page: currentPage, pageSize: listPageSize };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

/** สร้างฉบับร่างก่อนเปิดให้กลุ่มเป้าหมายตอบ */
export function createServiceEvaluation(draft: EvaluationDraft) {
  return prisma.serviceEvaluation.create({ data: draft, select: { id: true } });
}

/** ล็อกชุดคำถามหลังเผยแพร่และป้องกันการบันทึกทับเมื่อเปิดแก้จากหลายหน้าต่าง */
export async function updateServiceEvaluation(id: string, revision: number, draft: EvaluationDraft) {
  const result = await prisma.serviceEvaluation.updateMany({
    where: { id, revision, status: Status.DRAFT },
    data: { ...draft, revision: { increment: 1 } },
  });
  if (!result.count) throw new EvaluationError(409, "บันทึกไม่ได้เนื่องจากแบบประเมินเปลี่ยนแปลงแล้ว กรุณาโหลดรายการใหม่");
}

/** ใช้เงื่อนไขเวลาและ revision ในคำสั่งเดียวเพื่อป้องกันการแก้แบบเมื่อเลยเวลาเปิดรับแล้ว */
export async function changeServiceEvaluationStatus(id: string, change: EvaluationStatusChange) {
  const now = new Date();
  const scheduledWhere = { status: Status.PUBLISHED, opensAt: { gt: now } };
  let where: Prisma.ServiceEvaluationWhereInput;
  let data: Prisma.ServiceEvaluationUpdateManyMutationInput;
  switch (change.action) {
    case "publish": {
      const opensAt = change.opensAt ?? now;
      if (change.opensAt && opensAt <= now) throw new EvaluationError(400, "กรุณากำหนดเวลาเปิดรับในอนาคต หรือเลือกเปิดรับทันที");
      if (change.closesAt && change.closesAt <= opensAt) throw new EvaluationError(400, "เวลาปิดรับต้องอยู่หลังเวลาเปิดรับ");
      where = { status: Status.DRAFT };
      data = { status: Status.PUBLISHED, publishedAt: now, opensAt, closesAt: change.closesAt ?? null };
      break;
    }
    case "openNow":
      where = scheduledWhere;
      data = { opensAt: now };
      break;
    case "cancelSchedule":
      where = scheduledWhere;
      data = { status: Status.DRAFT, publishedAt: null, opensAt: null, closesAt: null };
      break;
    case "close":
      where = openEvaluationWhere(now);
      data = { status: Status.CLOSED, closedAt: now };
      break;
  }
  const result = await prisma.serviceEvaluation.updateMany({
    where: { ...where, id, revision: change.revision },
    data: { ...data, revision: { increment: 1 } },
  });
  if (!result.count) throw new EvaluationError(409, "สถานะแบบประเมินเปลี่ยนแปลงแล้ว กรุณาโหลดรายการใหม่");
}

/** ดึงแบบที่เปิดรับและบัญชีนี้ยังไม่เคยตอบ โดยเรียงแบบที่เปิดก่อนขึ้นก่อน */
export async function getPendingServiceEvaluation(respondentId: string, role: Role) {
  return prisma.serviceEvaluation.findFirst({
    where: { ...openEvaluationWhere(new Date()), audienceRoles: { has: role }, responses: { none: { respondentId } } },
    orderBy: [{ opensAt: "asc" }, { id: "asc" }],
    select: responseForm,
  });
}

/** ตรวจสถานะและจำนวนคำตอบใน transaction เดียวกัน รองรับการส่งซ้ำจากหลายแท็บ */
export async function submitServiceEvaluation(id: string, respondentId: string, role: Role, input: EvaluationResponse): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await prisma.$transaction(async (db) => {
        const evaluation = await db.serviceEvaluation.findUnique({
          where: { id }, select: {
            status: true, opensAt: true, closesAt: true, audienceRoles: true, questions: true, collectComment: true,
          },
        });
        if (!evaluation) throw new EvaluationError(404, "ไม่พบแบบประเมินนี้", "EVALUATION_UNAVAILABLE");
        if (!evaluation.audienceRoles.includes(role)) throw new EvaluationError(403, "แบบประเมินนี้ไม่เปิดให้บทบาทนี้ตอบ");
        const responded = await db.serviceEvaluationResponse.findUnique({
          where: { evaluationId_respondentId: { evaluationId: id, respondentId } }, select: { id: true },
        });
        if (responded) return;
        if (resolveEvaluationStatus(evaluation, new Date()) !== "OPEN") {
          throw new EvaluationError(409, "แบบประเมินนี้ไม่ได้เปิดรับคำตอบ", "EVALUATION_UNAVAILABLE");
        }
        if (input.scores.length !== evaluation.questions.length) {
          throw new EvaluationError(400, "กรุณาให้คะแนนทุกข้อก่อนส่งแบบประเมิน");
        }
        if (!evaluation.collectComment && input.comment !== undefined) {
          throw new EvaluationError(400, "แบบประเมินนี้ไม่มีช่องความคิดเห็น");
        }

        await db.serviceEvaluationResponse.create({
          data: {
            evaluationId: id, respondentId, comment: input.comment || null,
            ratings: { create: input.scores.map((score, questionIndex) => ({ score, questionIndex })) },
          },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)) throw error;
      if (error.code === "P2002") return;
      if (error.code !== "P2034") throw error;
    }
  }
  throw new EvaluationError(409, "ยังบันทึกคำตอบไม่ได้ กรุณาลองส่งอีกครั้ง");
}

/** รวมคะแนนของแบบเดียวจากกลุ่มคะแนนในฐานข้อมูล และอ่านความคิดเห็นโดยไม่คืนข้อมูลผู้ตอบ */
export async function readServiceEvaluationResults(id: string, page: number) {
  const now = new Date();
  return prisma.$transaction(async (db) => {
    const evaluation = await db.serviceEvaluation.findFirst({
      where: { id, status: { not: Status.DRAFT }, opensAt: { lte: now } },
      select: staffForm,
    });
    if (!evaluation) throw new EvaluationError(404, "ไม่พบผลแบบประเมินนี้");
    const commentsWhere = { evaluationId: id, comment: { not: null } };
    const groups = await db.serviceEvaluationRating.groupBy({
      by: ["questionIndex", "score"], where: { response: { evaluationId: id } }, _count: { _all: true },
    });
    const total = evaluation.collectComment ? await db.serviceEvaluationResponse.count({ where: commentsWhere }) : 0;
    const currentPage = Math.min(page, Math.max(1, Math.ceil(total / commentPageSize)));
    const comments = total ? await db.serviceEvaluationResponse.findMany({
      where: commentsWhere,
      orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      skip: (currentPage - 1) * commentPageSize,
      take: commentPageSize,
      select: { id: true, comment: true },
    }) : [];
    const { questions, _count, ...form } = evaluation;
    return {
      evaluation: { ...form, status: resolveEvaluationStatus(form, now) },
      responseCount: _count.responses,
      ...summarizeServiceEvaluation(questions, groups.map(({ questionIndex, score, _count }) => ({ questionIndex, score, count: _count._all }))),
      comments: { items: comments, total, page: currentPage, pageSize: commentPageSize },
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
