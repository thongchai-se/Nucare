-- รอบทำ GHQ-28 ซ้ำของแต่ละกลุ่มตาม TOR 6.4
ALTER TABLE "SiteSettings"
  ADD COLUMN "groupRoundNormalDays" INTEGER NOT NULL DEFAULT 180,
  ADD COLUMN "groupRoundMediumDays" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN "groupRoundHighDays" INTEGER NOT NULL DEFAULT 30;
