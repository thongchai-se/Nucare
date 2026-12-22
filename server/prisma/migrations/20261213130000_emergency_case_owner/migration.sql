BEGIN;

ALTER TABLE "EmergencyCase"
  ADD COLUMN "ownerUserId" TEXT,
  ADD COLUMN "ownerClaimedAt" TIMESTAMP(3);

-- ใช้เหตุการณ์รับเคสล่าสุด แม้บัญชีผู้รับเคสนั้นจะถูกลบไปแล้ว
WITH latest_claim AS (
  SELECT DISTINCT ON ("entityId") "entityId", "actorUserId", "createdAt"
  FROM "AuditLog"
  WHERE "entityType" = 'EmergencyCase'
    AND "action" = 'mental-health.emergency.update-status'
    AND "entityId" IS NOT NULL
    AND "description" ~ '(^|[[:space:]])status=IN_PROGRESS([[:space:]]|$)'
  ORDER BY "entityId", "createdAt" DESC, "id" DESC
)
UPDATE "EmergencyCase" AS emergency
SET "ownerUserId" = owner."id", "ownerClaimedAt" = claim."createdAt"
FROM latest_claim AS claim
LEFT JOIN "User" AS owner ON owner."id" = claim."actorUserId"
WHERE emergency."id" = claim."entityId";

CREATE INDEX "EmergencyCase_ownerUserId_idx" ON "EmergencyCase"("ownerUserId");
ALTER TABLE "EmergencyCase" ADD CONSTRAINT "EmergencyCase_ownerUserId_fkey"
  FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
