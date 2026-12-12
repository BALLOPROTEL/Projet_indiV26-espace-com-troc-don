CREATE TABLE "notification"."notification_privacy_cutoffs" (
    "subjectKey" VARCHAR(64) NOT NULL,
    "cutoff" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "notification_privacy_cutoffs_pkey" PRIMARY KEY ("subjectKey")
);
