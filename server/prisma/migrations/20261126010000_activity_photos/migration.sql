CREATE TABLE "ActivityPhoto" (
  "id" SERIAL PRIMARY KEY,
  "activityId" TEXT NOT NULL REFERENCES "SiteMediaItem"("id") ON UPDATE CASCADE ON DELETE CASCADE,
  "digest" TEXT NOT NULL,
  "mime" TEXT NOT NULL,
  "content" BYTEA NOT NULL,
  "caption" TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX "ActivityPhoto_activityId_digest_key" ON "ActivityPhoto"("activityId", "digest");
