import { ConfigService } from '@nestjs/config';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { ListingAvailabilityStatus, ListingOperationType, ListingReportReason, ListingReportStatus, ListingStatus } from '../generated/prisma';
import { redactModerationDecisions } from '../src/contact/moderation-audit-privacy';
import { ListingReportsService } from '../src/listings/listing-reports.service';
import { ListingImagesService } from '../src/listings/listing-images.service';
import { ListingsService } from '../src/listings/listings.service';
import { UploadedImageFile } from '../src/listings/image-file.validator';
import { MarketplaceRulesService } from '../src/marketplace/marketplace-rules.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { ObjectStorageService } from '../src/storage/object-storage.service';

// Guard even direct Jest invocation before creating clients or touching data.
const run = process.env.GITHUB_RUN_ID ?? '';
const attempt = process.env.GITHUB_RUN_ATTEMPT ?? '';
const expectedDb = 'simp03_storage_' + run + '_' + attempt;
const expectedUrl = 'postgresql://app:app_ci_password@127.0.0.1:5432/' + expectedDb + '?schema=catalog';
if (process.env.CATALOG_STORAGE_FIXTURE_MODE === 'local') {
  execFileSync(process.execPath, [resolve(__dirname, '../../../scripts/catalog-storage-local-target.mjs')], { stdio: 'inherit' });
} else if (
  process.env.GITHUB_ACTIONS !== 'true' ||
  process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
  !/^[0-9a-f]{40}$/.test(process.env.GITHUB_SHA ?? '') ||
  !/^[0-9]+$/.test(run) || !/^[0-9]+$/.test(attempt) ||
  expectedDb.length > 63 ||
  process.env.CATALOG_DATABASE_URL !== expectedUrl ||
  process.env.S3_ENDPOINT !== 'http://127.0.0.1:9000' ||
  process.env.S3_BUCKET !== 'listing-images' ||
  process.env.S3_FORCE_PATH_STYLE !== 'true'
) {
  throw new Error('Catalog storage integration requires the isolated hosted CI fixture');
}

describe('Catalog PostgreSQL and MinIO storage integration', () => {
  const prisma = new PrismaService();
  const storage = new ObjectStorageService(new ConfigService());
  const images = new ListingImagesService(prisma, storage);
  const listings = new ListingsService(prisma, new MarketplaceRulesService());
  const ownerId = 'simp03-storage-' + randomUUID();
  let listingId: string | undefined;

  // Distinct synthetic PNG-signature buffers, as in the original Legacy test.
  // This checks storage fidelity, not full image decoding.
  function png(index: number): UploadedImageFile {
    const buffer = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('catalog-storage-fixture-' + index),
    ]);
    return { buffer, mimetype: 'image/png', originalname: 'image-' + index + '.png', size: buffer.length };
  }

  beforeAll(async () => {
    await storage.assertReady();
  });

  afterAll(async () => {
    try {
      if (listingId) {
        const fixture = await prisma.listing.findUniqueOrThrow({
          where: { id: listingId },
          include: { images: true },
        });
        expect(fixture.ownerId).toBe(ownerId);
        const keys = fixture.images.map(image => image.objectKey);
        for (const key of keys) {
          expect(key.startsWith('listings/' + listingId + '/')).toBe(true);
        }
        // Only objects created by this test, never a prefix/bucket deletion.
        // The isolated database itself is disposed of with the CI container.
        await storage.deleteObjects(keys);
      }
    } finally {
      await prisma.$disconnect();
    }
  }, 30_000);

  it('stores five private objects and exposes their exact bytes only after approval', async () => {
    const created = await listings.create(ownerId, {
      title: 'Synthetic Catalog storage fixture',
      description: 'Disposable PostgreSQL and MinIO integration fixture.',
      operationType: ListingOperationType.TRADE,
      tradeWishes: ['Console', 'Tablette', 'Écran', 'Clavier', 'Casque'],
    });
    listingId = created.id;
    expect(created.status).toBe(ListingStatus.PENDING);
    expect(created.ownerId).toBe(ownerId);
    expect((await listings.findMine(ownerId)).map(row => row.id)).toContain(listingId);
    const files = [0, 1, 2, 3, 4].map(png);
    const uploaded = await images.replaceOwnedImages(listingId, ownerId, files);
    expect(uploaded).toHaveLength(5);
    expect(uploaded.map(image => image.position)).toEqual([0, 1, 2, 3, 4]);

    const persisted = await prisma.listing.findUniqueOrThrow({
      where: { id: listingId },
      include: { images: { orderBy: { position: 'asc' } }, tradeWishes: true },
    });
    expect(persisted.status).toBe(ListingStatus.PENDING);
    expect(persisted.images).toHaveLength(5);
    expect(persisted.tradeWishes).toHaveLength(5);
    expect(new Set(persisted.images.map(image => image.objectKey)).size).toBe(5);
    await expect(listings.findPublicById(listingId)).rejects.toBeInstanceOf(NotFoundException);
    await expect(images.findPublicImages(listingId)).rejects.toBeInstanceOf(NotFoundException);

    for (const [position, row] of persisted.images.entries()) {
      const file = files[position]!;
      const visible = uploaded[position]!;
      expect(row.position).toBe(position);
      expect(row.mimeType).toBe(file.mimetype);
      expect(row.sizeBytes).toBe(file.buffer.length);
      expect(row.objectKey.startsWith('listings/' + listingId + '/')).toBe(true);
      expect(visible.id).toBe(row.id);
      expect(visible.mimeType).toBe(row.mimeType);
      expect(visible.sizeBytes).toBe(row.sizeBytes);
      expect(visible.contentUrl).toBe('/api/listings/' + listingId + '/images/' + row.id + '/content');
      expect(visible).not.toHaveProperty('objectKey');
      // Unsigned access to each known object is forbidden, not merely bucket listing.
      const unsigned = await fetch(process.env.S3_ENDPOINT + '/listing-images/' + row.objectKey, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
      try {
        expect(unsigned.status).toBe(403);
      } finally {
        await unsigned.body?.cancel();
      }
      const raw = await storage.readObject(row.objectKey);
      expect(raw.contentType).toBe(file.mimetype);
      expect(raw.contentLength).toBe(file.buffer.length);
      expect(raw.body).toEqual(file.buffer);
      await expect(images.readPublicImage(listingId, row.id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(images.readAuthorizedImage(listingId, row.id, 'stranger-' + ownerId, false)).rejects.toBeInstanceOf(ForbiddenException);
      for (const [actor, canModerate] of [[ownerId, false], ['moderator-' + ownerId, true]] as const) {
        const privateImage = await images.readAuthorizedImage(listingId, row.id, actor, canModerate);
        expect(privateImage.body).toEqual(file.buffer);
        expect(privateImage.contentType).toBe(file.mimetype);
        expect(privateImage.contentLength).toBe(file.buffer.length);
      }
    }

    const moderatorId = 'moderator-' + ownerId;
    const reason = 'Synthetic rejection before resubmission';
    await listings.reject(listingId, { reviewedUpdatedAt: persisted.updatedAt.toISOString(), reason }, moderatorId);
    const rejectedAudit = await prisma.moderationDecision.findMany({ where: { listingId } });
    expect(rejectedAudit).toHaveLength(1);
    expect(rejectedAudit[0]).toMatchObject({
      actorId: moderatorId, action: 'REJECT', beforeState: 'PENDING',
      afterState: 'REJECTED', reasonText: reason, reviewedUpdatedAt: persisted.updatedAt,
    });
    const beforeEdit = await prisma.listing.findUniqueOrThrow({
      where: { id: listingId }, include: { tradeWishes: { orderBy: { position: 'asc' } } },
    });
    await prisma.$executeRaw`ALTER TABLE "ListingTradeWish" ADD CONSTRAINT j05_test_reject_wish CHECK ("label" <> 'J05_BLOCKED_WISH') NOT VALID`;
    try {
      await expect(listings.updateOwned(listingId, ownerId, {
        title: 'Must roll back', tradeWishes: ['J05_BLOCKED_WISH', 'A', 'B', 'C', 'D'],
      })).rejects.toThrow();
      expect(await prisma.listing.findUniqueOrThrow({
        where: { id: listingId }, include: { tradeWishes: { orderBy: { position: 'asc' } } },
      })).toEqual(beforeEdit);
    } finally {
      await prisma.$executeRaw`ALTER TABLE "ListingTradeWish" DROP CONSTRAINT j05_test_reject_wish`;
    }

    const resubmitted = await listings.updateOwned(listingId, ownerId, { title: 'Resubmitted storage fixture' });
    expect(resubmitted.status).toBe(ListingStatus.PENDING);
    expect(resubmitted.moderationReason).toBeNull();

    // Fault injection is permitted only by the isolated fixture guard above.
    await prisma.$executeRaw`ALTER TABLE "ModerationDecision" ADD CONSTRAINT j05_test_reject_approval CHECK ("action" <> 'APPROVE') NOT VALID`;
    try {
      await expect(listings.approve(listingId, resubmitted.updatedAt.toISOString(), moderatorId)).rejects.toThrow();
      expect((await prisma.listing.findUniqueOrThrow({ where: { id: listingId } })).status).toBe(ListingStatus.PENDING);
      expect(await prisma.moderationDecision.count({ where: { listingId } })).toBe(1);
    } finally {
      await prisma.$executeRaw`ALTER TABLE "ModerationDecision" DROP CONSTRAINT j05_test_reject_approval`;
    }

    const outcomes = await Promise.allSettled([
      listings.approve(listingId, resubmitted.updatedAt.toISOString(), moderatorId),
      listings.approve(listingId, resubmitted.updatedAt.toISOString(), 'other-' + moderatorId),
    ]);
    const winners = outcomes.filter(result => result.status === 'fulfilled');
    expect(winners).toHaveLength(1);
    const approved = winners[0]?.value;
    if (!approved) throw new Error('Expected exactly one successful moderation claim');
    const history = await prisma.moderationDecision.findMany({ where: { listingId }, orderBy: { occurredAt: 'asc' } });
    expect(history.map(row => row.action)).toEqual(['REJECT', 'APPROVE']);
    expect(history[1]).toMatchObject({
      beforeState: 'PENDING', afterState: 'APPROVED', reasonCode: 'PUBLICATION_VALIDATED',
      reviewedUpdatedAt: resubmitted.updatedAt,
    });
    expect([moderatorId, 'other-' + moderatorId]).toContain(history[1]?.actorId);
    await prisma.$transaction(tx => redactModerationDecisions(tx, moderatorId, 'anon-' + moderatorId, [listingId!]));
    const redacted = await prisma.moderationDecision.findMany({ where: { listingId } });
    expect(redacted).toHaveLength(2);
    expect(redacted.every(row => row.actorId !== moderatorId && row.reasonText === null)).toBe(true);
    expect(redacted.map(row => row.id).sort((left, right) => left.localeCompare(right)))
      .toEqual(history.map(row => row.id).sort((left, right) => left.localeCompare(right)));
    expect(approved.status).toBe(ListingStatus.APPROVED);
    const publicListing = await listings.findPublicById(listingId);
    expect(publicListing.id).toBe(listingId);
    expect(publicListing).not.toHaveProperty('actorId');
    expect(publicListing).not.toHaveProperty('moderationDecisions');
    expect(publicListing.images).toHaveLength(5);
    expect(publicListing.tradeWishes).toHaveLength(5);
    const publicImages = await images.findPublicImages(listingId);
    expect(publicImages).toEqual(uploaded);
    for (const [position, image] of publicImages.entries()) {
      expect(image).not.toHaveProperty('objectKey');
      expect(publicListing.images[position]).not.toHaveProperty('objectKey');
      const read = await images.readPublicImage(listingId, image.id);
      expect(read.contentType).toBe(files[position]!.mimetype);
      expect(read.contentLength).toBe(files[position]!.buffer.length);
      expect(read.body).toEqual(files[position]!.buffer);
    }
  }, 60_000);

  it('prevents a stale owner edit from overwriting an approval or a stale approval from validating edited content', async () => {
    if (!listingId) throw new Error('Expected the synthetic storage fixture');
    const id = listingId;
    // Reset only this synthetic row in the isolated fixture, retaining assets.
    const pending = await prisma.listing.update({
      where: { id }, data: { status: ListingStatus.PENDING, moderationReason: null },
      include: { tradeWishes: { orderBy: { position: 'asc' } } },
    });
    const newWishes = ['Livre', 'Chaise', 'Lampe', 'Disque', 'Vélo'];
    const results = await Promise.allSettled([
      listings.updateOwned(id, ownerId, { title: 'Concurrent owner edit', tradeWishes: newWishes }),
      listings.approve(id, pending.updatedAt.toISOString(), 'moderator-race-' + ownerId),
    ]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const current = await prisma.listing.findUniqueOrThrow({
      where: { id }, include: { tradeWishes: { orderBy: { position: 'asc' } } },
    });
    if (results[0]?.status === 'fulfilled') {
      expect(current.status).toBe(ListingStatus.PENDING);
      expect(current.title).toBe('Concurrent owner edit');
      expect(current.tradeWishes.map(wish => wish.label)).toEqual(newWishes);
      expect(current.updatedAt.getTime()).toBeGreaterThan(pending.updatedAt.getTime());
    } else {
      expect(current.status).toBe(ListingStatus.APPROVED);
      expect(current.title).toBe(pending.title);
      expect(current.tradeWishes.map(wish => wish.label)).toEqual(pending.tradeWishes.map(wish => wish.label));
    }
  }, 60_000);

  it('records report decisions once and rolls back report and listing when audit insertion fails', async () => {
    const reports = new ListingReportsService(prisma);
    const target = await prisma.listing.create({
      data: {
        ownerId, title: 'Synthetic report fixture', description: 'Disposable audit fixture',
        operationType: ListingOperationType.DONATION, status: ListingStatus.APPROVED,
      },
    });
    const report = await prisma.listingReport.create({
      data: { listingId: target.id, reporterId: 'reporter-' + ownerId, reason: ListingReportReason.SCAM },
    });
    const actor = 'report-moderator-' + ownerId;
    await reports.review(report.id, actor, { status: ListingReportStatus.REVIEWED });
    await reports.review(report.id, 'other-' + actor, { status: ListingReportStatus.REVIEWED });
    await reports.review(report.id, actor, { status: ListingReportStatus.DISMISSED });
    const before = await prisma.listingReport.findUniqueOrThrow({ where: { id: report.id } });
    const beforeListing = await prisma.listing.findUniqueOrThrow({ where: { id: target.id } });
    await prisma.$executeRaw`ALTER TABLE "ModerationDecision" ADD CONSTRAINT j05_test_report_audit CHECK ("action" <> 'REPORT_ACTIONED') NOT VALID`;
    try {
      await expect(reports.review(report.id, actor, { status: ListingReportStatus.ACTIONED })).rejects.toThrow();
      expect(await prisma.listingReport.findUniqueOrThrow({ where: { id: report.id } })).toEqual(before);
      expect(await prisma.listing.findUniqueOrThrow({ where: { id: target.id } })).toEqual(beforeListing);
      expect(await prisma.moderationDecision.count({ where: { reportId: report.id } })).toBe(2);
    } finally {
      await prisma.$executeRaw`ALTER TABLE "ModerationDecision" DROP CONSTRAINT j05_test_report_audit`;
    }
    await prisma.listing.update({ where: { id: target.id }, data: { availabilityStatus: ListingAvailabilityStatus.RESERVED } });
    await expect(reports.review(report.id, actor, { status: ListingReportStatus.ACTIONED })).rejects.toThrow('A reserved or completed listing');
    await prisma.listing.update({ where: { id: target.id }, data: { availabilityStatus: ListingAvailabilityStatus.AVAILABLE } });

    const concurrent = await Promise.allSettled([
      reports.review(report.id, actor, { status: ListingReportStatus.ACTIONED }),
      reports.review(report.id, 'other-' + actor, { status: ListingReportStatus.ACTIONED }),
    ]);
    expect(concurrent.some(result => result.status === 'fulfilled')).toBe(true);
    const audit = await prisma.moderationDecision.findMany({ where: { reportId: report.id } });
    expect(audit).toHaveLength(3);
    expect(audit.map(row => row.action)).toEqual(expect.arrayContaining(['REPORT_REVIEWED', 'REPORT_DISMISSED', 'REPORT_ACTIONED']));
    expect(audit.find(row => row.action === 'REPORT_ACTIONED')).toMatchObject({
      listingId: target.id, beforeState: 'DISMISSED', afterState: 'ACTIONED', reasonCode: 'SCAM', reasonText: null,
    });
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: target.id } })).status).toBe(ListingStatus.REJECTED);
    expect((await prisma.listingReport.findUniqueOrThrow({ where: { id: report.id } })).status).toBe(ListingReportStatus.ACTIONED);
    await reports.review(report.id, actor, { status: ListingReportStatus.ACTIONED });
    expect(await prisma.moderationDecision.count({ where: { reportId: report.id } })).toBe(3);
  }, 60_000);
});
