-- ปิดเฉพาะคำขอยกเลิกที่ค้างอยู่และการแจ้งเตือนที่ผูกไว้
WITH cancelled AS (
  UPDATE "ConsultationRequest"
  SET "status" = 'CANCELLED', "closedAt" = COALESCE("closedAt", now()), "updatedAt" = now()
  WHERE "status" = 'CANCEL_REQUESTED'
  RETURNING "alertId"
)
UPDATE "Alert" AS a
SET "status" = 'CLOSED', "closedAt" = COALESCE(a."closedAt", now()), "updatedAt" = now()
FROM cancelled
WHERE a."id" = cancelled."alertId" AND a."status" <> 'CLOSED';
