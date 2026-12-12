-- Frozen historical schema fixture, not an active migration.
-- DDL from 440fc75d9723a1b6718589e37c372ad56fe095a1: apps/api/prisma/migrations/20260925_130000_add_listing/migration.sql and apps/api/prisma/migrations/20260926_210000_add_marketplace_workflow/migration.sql.
-- Later historical corrective migrations only update rows. The synthetic rows
-- below represent valid post-correction data. Never load into a user database.
BEGIN;
SET LOCAL search_path TO public;
-- LOT 3 - community trade/donation listings and moderation

CREATE TYPE "ListingOperationType" AS ENUM ('TRADE', 'DONATION');
CREATE TYPE "ListingStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "Listing" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(2000) NOT NULL,
    "operationType" "ListingOperationType" NOT NULL,
    "status" "ListingStatus" NOT NULL DEFAULT 'PENDING',
    "moderationReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Listing_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Listing_ownerId_createdAt_idx"
ON "Listing"("ownerId", "createdAt");

CREATE INDEX "Listing_status_createdAt_idx"
ON "Listing"("status", "createdAt");

-- LOT 9B-A - marketplace domain foundation:
-- listing availability, images, trade wishes, proposals and transactions.

CREATE TYPE "ListingAvailabilityStatus" AS ENUM (
    'AVAILABLE',
    'RESERVED',
    'COMPLETED'
);

CREATE TYPE "ProposalType" AS ENUM (
    'DONATION_REQUEST',
    'TRADE_OFFER'
);

CREATE TYPE "ProposalStatus" AS ENUM (
    'PENDING',
    'ACCEPTED',
    'REJECTED',
    'CANCELLED'
);

CREATE TYPE "MarketplaceTransactionStatus" AS ENUM (
    'IN_PROGRESS',
    'COMPLETED',
    'CANCELLED'
);

ALTER TABLE "Listing"
ADD COLUMN "availabilityStatus" "ListingAvailabilityStatus"
NOT NULL DEFAULT 'AVAILABLE';

CREATE TABLE "ListingImage" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "objectKey" VARCHAR(500) NOT NULL,
    "mimeType" VARCHAR(100) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ListingImage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ListingTradeWish" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ListingTradeWish_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Proposal" (
    "id" TEXT NOT NULL,
    "targetListingId" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "type" "ProposalType" NOT NULL,
    "offeredListingId" TEXT,
    "message" VARCHAR(1000),
    "status" "ProposalStatus" NOT NULL DEFAULT 'PENDING',
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Proposal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MarketplaceTransaction" (
    "id" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "targetListingId" TEXT NOT NULL,
    "offeredListingId" TEXT,
    "ownerId" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "status" "MarketplaceTransactionStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "ownerConfirmedAt" TIMESTAMP(3),
    "requesterConfirmedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketplaceTransaction_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Listing_status_availabilityStatus_createdAt_idx"
ON "Listing"("status", "availabilityStatus", "createdAt");

CREATE UNIQUE INDEX "ListingImage_objectKey_key"
ON "ListingImage"("objectKey");

CREATE UNIQUE INDEX "ListingImage_listingId_position_key"
ON "ListingImage"("listingId", "position");

CREATE INDEX "ListingImage_listingId_idx"
ON "ListingImage"("listingId");

CREATE UNIQUE INDEX "ListingTradeWish_listingId_position_key"
ON "ListingTradeWish"("listingId", "position");

CREATE INDEX "ListingTradeWish_listingId_idx"
ON "ListingTradeWish"("listingId");

CREATE INDEX "Proposal_targetListingId_status_createdAt_idx"
ON "Proposal"("targetListingId", "status", "createdAt");

CREATE INDEX "Proposal_requesterId_createdAt_idx"
ON "Proposal"("requesterId", "createdAt");

CREATE INDEX "Proposal_offeredListingId_status_idx"
ON "Proposal"("offeredListingId", "status");

CREATE UNIQUE INDEX "MarketplaceTransaction_proposalId_key"
ON "MarketplaceTransaction"("proposalId");

CREATE INDEX "MarketplaceTransaction_ownerId_status_createdAt_idx"
ON "MarketplaceTransaction"("ownerId", "status", "createdAt");

CREATE INDEX "MarketplaceTransaction_requesterId_status_createdAt_idx"
ON "MarketplaceTransaction"("requesterId", "status", "createdAt");

CREATE INDEX "MarketplaceTransaction_targetListingId_status_idx"
ON "MarketplaceTransaction"("targetListingId", "status");

CREATE INDEX "MarketplaceTransaction_offeredListingId_status_idx"
ON "MarketplaceTransaction"("offeredListingId", "status");

ALTER TABLE "ListingImage"
ADD CONSTRAINT "ListingImage_listingId_fkey"
FOREIGN KEY ("listingId") REFERENCES "Listing"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ListingTradeWish"
ADD CONSTRAINT "ListingTradeWish_listingId_fkey"
FOREIGN KEY ("listingId") REFERENCES "Listing"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Proposal"
ADD CONSTRAINT "Proposal_targetListingId_fkey"
FOREIGN KEY ("targetListingId") REFERENCES "Listing"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Proposal"
ADD CONSTRAINT "Proposal_offeredListingId_fkey"
FOREIGN KEY ("offeredListingId") REFERENCES "Listing"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MarketplaceTransaction"
ADD CONSTRAINT "MarketplaceTransaction_proposalId_fkey"
FOREIGN KEY ("proposalId") REFERENCES "Proposal"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MarketplaceTransaction"
ADD CONSTRAINT "MarketplaceTransaction_targetListingId_fkey"
FOREIGN KEY ("targetListingId") REFERENCES "Listing"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MarketplaceTransaction"
ADD CONSTRAINT "MarketplaceTransaction_offeredListingId_fkey"
FOREIGN KEY ("offeredListingId") REFERENCES "Listing"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

-- Fixed IDs and timestamps; no real user, file, credential or identity.
INSERT INTO public."Listing" ("id","ownerId","title","description","operationType","status","availabilityStatus","moderationReason","createdAt","updatedAt")
VALUES
('fixture-trade-a','fixture-owner-a','Fixture trade A','Synthetic trade target','TRADE','APPROVED','COMPLETED',NULL,'2026-09-27 10:00:00','2026-09-28 11:00:00'),
('fixture-trade-b','fixture-owner-b','Fixture trade B','Synthetic trade offer','TRADE','APPROVED','COMPLETED',NULL,'2026-09-27 10:10:00','2026-09-28 11:00:00'),
('fixture-donation','fixture-owner-a','Fixture donation','Synthetic donation','DONATION','APPROVED','RESERVED',NULL,'2026-09-27 10:20:00','2026-09-28 11:00:00');

INSERT INTO public."ListingImage" ("id","listingId","objectKey","mimeType","sizeBytes","position","createdAt")
SELECT l.id || '-image-' || n, l.id, 'fixture/' || l.id || '/' || n || '.png', 'image/png', 100+n, n, '2026-09-27 10:30:00'
FROM public."Listing" l CROSS JOIN generate_series(1,5) n;

INSERT INTO public."ListingTradeWish" ("id","listingId","label","position","createdAt")
SELECT l.id || '-wish-' || n, l.id, 'Fixture wish ' || n, n, '2026-09-27 10:35:00'
FROM public."Listing" l CROSS JOIN generate_series(1,5) n
WHERE l."operationType"='TRADE';

INSERT INTO public."Proposal" ("id","targetListingId","requesterId","type","offeredListingId","message","status","resolvedAt","createdAt","updatedAt")
VALUES
('fixture-proposal-trade','fixture-trade-a','fixture-owner-b','TRADE_OFFER','fixture-trade-b','Synthetic exchange','ACCEPTED','2026-09-28 09:00:00','2026-09-27 12:00:00','2026-09-28 09:00:00'),
('fixture-proposal-donation','fixture-donation','fixture-owner-c','DONATION_REQUEST',NULL,NULL,'ACCEPTED','2026-09-28 10:00:00','2026-09-27 12:10:00','2026-09-28 10:00:00');

INSERT INTO public."MarketplaceTransaction" ("id","proposalId","targetListingId","offeredListingId","ownerId","requesterId","status","ownerConfirmedAt","requesterConfirmedAt","completedAt","cancelledAt","createdAt","updatedAt")
VALUES
('fixture-tx-trade','fixture-proposal-trade','fixture-trade-a','fixture-trade-b','fixture-owner-a','fixture-owner-b','COMPLETED','2026-09-28 10:30:00','2026-09-28 11:00:00','2026-09-28 11:00:00',NULL,'2026-09-28 09:00:00','2026-09-28 11:00:00'),
('fixture-tx-donation','fixture-proposal-donation','fixture-donation',NULL,'fixture-owner-a','fixture-owner-c','IN_PROGRESS','2026-09-28 10:45:00',NULL,NULL,NULL,'2026-09-28 10:00:00','2026-09-28 10:45:00');
COMMIT;
