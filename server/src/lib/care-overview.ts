import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { type parseCareReportPeriod } from "./care-report-period";
import { STUDENT_COUNSELING_SOURCE } from "./student-counseling-request";

type Period = NonNullable<ReturnType<typeof parseCareReportPeriod>>;
type ReportRow = { metric: string; key: string | null; label: string | null; count: number };

/** รวมข้อมูลที่ฐานโดยใช้เวลาเกิดรายการ และเก็บเคสย้อนหลังที่จำแนกไม่ได้ไว้ในยอดแยก */
export async function getCareOverview(period: Period) {
  const within = (column: Prisma.Sql) => period.start && period.end
    ? Prisma.sql`${column} >= (${period.start}::timestamptz AT TIME ZONE 'UTC')
      AND ${column} < (${period.end}::timestamptz AT TIME ZONE 'UTC')`
    : Prisma.sql`TRUE`;
  const dailyRange = period.from && period.to
    ? Prisma.sql`"day" BETWEEN ${period.from}::date AND ${period.to}::date`
    : Prisma.sql`TRUE`;

  // sourceId เป็นรหัสจากหลายชนิดข้อมูล จึงต้องจำกัดชนิดก่อน JOIN และรวมที่ฐานข้อมูล
  const rows = await prisma.$queryRaw<ReportRow[]>`
    WITH referrals AS (
      SELECT r."advisorId", r."senderTeacherKind", r."sourceType", r."sourceId", r."target", r."createdAt",
        (r."sourceType" IS NOT DISTINCT FROM ${STUDENT_COUNSELING_SOURCE}
          OR r."requestedSpecialistId" IS NOT NULL OR r."studentRequestChannel" IS NOT NULL) AS direct
      FROM "CaseReferral" r WHERE ${within(Prisma.sql`r."createdAt"`)}
    ), senders AS (
      SELECT CASE WHEN r."senderTeacherKind" IS NOT NULL THEN r."senderTeacherKind"::text
        WHEN EXISTS (
          SELECT 1 FROM "StudentAdvisorAssignment" a WHERE a."advisorId" = r."advisorId"
            AND a."assignedAt" <= r."createdAt" AND (a."isActive" OR a."updatedAt" > r."createdAt")
        ) THEN 'ADVISOR' ELSE 'UNKNOWN' END AS kind
      FROM referrals r JOIN "User" u ON u.id = r."advisorId"
      WHERE NOT r.direct AND (r."senderTeacherKind" IS NOT NULL
        OR u.role IN ('ADVISOR', 'INSTRUCTOR') OR u."additionalRoles" && ARRAY['ADVISOR', 'INSTRUCTOR']::"Role"[])
    )
    SELECT 'survey' AS metric, s.id AS key, s.title AS label, COUNT(*)::int AS count
    FROM referrals r
    LEFT JOIN "SurveyResponse" sr ON r."sourceId" = sr.id
    LEFT JOIN "Survey" s ON s.id = sr."surveyId"
    WHERE r."sourceType" = 'SurveyResponse' GROUP BY s.id, s.title
    UNION ALL
    SELECT 'sender', kind, NULL, COUNT(*)::int FROM senders GROUP BY kind
    UNION ALL
    -- นับคำขอทุกสถานะตามวันส่ง รวมรอบันทึกผล โดยไม่อนุมานผลการนัด
    SELECT 'consult', NULL, NULL, COUNT(*)::int FROM "ConsultationRequest" c
      WHERE c."teacherKind" = 'INSTRUCTOR' AND ${within(Prisma.sql`c."createdAt"`)}
    UNION ALL
    SELECT 'consult', 'unknown', NULL, COUNT(*)::int FROM "ConsultationRequest" c
      WHERE c."teacherKind" IS NULL AND ${within(Prisma.sql`c."createdAt"`)}
        AND NOT EXISTS (SELECT 1 FROM "StudentAdvisorAssignment" a WHERE a."advisorId" = c."teacherId"
          AND a."assignedAt" <= c."createdAt" AND (a."isActive" OR a."updatedAt" > c."createdAt"))
    UNION ALL
    SELECT 'specialist', CASE WHEN direct THEN 'direct' ELSE 'referral' END, NULL, COUNT(*)::int
      FROM referrals WHERE "target" = 'COUNSELING_CENTER' GROUP BY direct
    UNION ALL
    SELECT 'specialist', 'identifiedChat', NULL, COALESCE(SUM("acceptedCount"), 0)::int
      FROM "IdentifiedConsultationDailyTotal" WHERE ${dailyRange}
    UNION ALL
    SELECT 'hospital', 'case', NULL, COUNT(*)::int FROM "CaseReferral" r
      WHERE r."hospitalReferredAt" IS NOT NULL AND ${within(Prisma.sql`r."hospitalReferredAt"`)}
    UNION ALL
    SELECT 'hospital', 'chat', NULL, COALESCE(SUM("hospitalCount"), 0)::int
      FROM "IdentifiedConsultationDailyTotal" WHERE ${dailyRange}
  `;
  const count = (metric: string, key: string | null) => rows.find((row) => row.metric === metric && row.key === key)?.count ?? 0;
  const surveys = rows.filter(({ metric }) => metric === "survey")
    .map(({ key, label, count }) => ({ id: key, title: label ?? "ไม่พบแบบสอบถามต้นทาง", count }))
    .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title, "th"));

  return {
    period: { from: period.from, to: period.to },
    surveys,
    senders: { advisor: count("sender", "ADVISOR"), instructor: count("sender", "INSTRUCTOR"), unknown: count("sender", "UNKNOWN") },
    instructorConsultations: count("consult", null),
    unclassifiedConsultations: count("consult", "unknown"),
    specialist: { referral: count("specialist", "referral"), direct: count("specialist", "direct"), identifiedChat: count("specialist", "identifiedChat") },
    hospital: { case: count("hospital", "case"), chat: count("hospital", "chat") },
  };
}
