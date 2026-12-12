CREATE TYPE "ModerationDecisionAction" AS ENUM ('APPROVE', 'REJECT');

CREATE TABLE "ModerationDecision" (
  "id" TEXT NOT NULL,
  "listingId" TEXT NOT NULL,
  "reportId" TEXT,
  "actorId" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "action" "ModerationDecisionAction" NOT NULL,
  "beforeState" VARCHAR(32) NOT NULL,
  "afterState" VARCHAR(32) NOT NULL,
  "reasonCode" VARCHAR(64) NOT NULL,
  "reasonText" VARCHAR(500),
  "reviewedUpdatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ModerationDecision_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ModerationDecision_listingId_occurredAt_id_idx" ON "ModerationDecision"("listingId", "occurredAt", "id");
CREATE INDEX "ModerationDecision_reportId_occurredAt_idx" ON "ModerationDecision"("reportId", "occurredAt");
CREATE INDEX "ModerationDecision_actorId_occurredAt_idx" ON "ModerationDecision"("actorId", "occurredAt");
