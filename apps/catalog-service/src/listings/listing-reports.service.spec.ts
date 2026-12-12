import {
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import {
  ListingAvailabilityStatus,
  ListingReportReason,
  ListingReportStatus,
  ListingStatus,
  ModerationDecisionAction,
} from '../../generated/prisma';
import type { PrismaService } from '../prisma/prisma.service';
import { ListingReportsService } from './listing-reports.service';

describe('ListingReportsService', () => {
  const tx = {
    listing: { updateMany: jest.fn() },
    listingReport: { updateMany: jest.fn(), findUniqueOrThrow: jest.fn() },
    moderationDecision: { create: jest.fn() },
  };
  const prisma = {
    listing: {
      findFirst: jest.fn(),
    },
    listingReport: {
      findUnique: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn(
      async (callback: (client: typeof tx) => Promise<unknown>) =>
        callback(tx),
    ),
  } as unknown as PrismaService;
  const service = new ListingReportsService(prisma);

  beforeEach(() => {
    jest.clearAllMocks();
    tx.listing.updateMany.mockResolvedValue({ count: 1 });
    tx.listingReport.updateMany.mockResolvedValue({ count: 1 });
    tx.moderationDecision.create.mockResolvedValue({ id: 'decision-1' });
  });

  it('rejects self-reporting', async () => {
    (prisma.listing.findFirst as jest.Mock).mockResolvedValue({
      id: 'listing-1',
      ownerId: 'user-1',
    });

    await expect(
      service.create('user-1', 'listing-1', {
        reason: ListingReportReason.OTHER,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a duplicate report by the same account', async () => {
    (prisma.listing.findFirst as jest.Mock).mockResolvedValue({
      id: 'listing-1',
      ownerId: 'owner-1',
    });
    (prisma.listingReport.findUnique as jest.Mock).mockResolvedValue({
      id: 'report-existing',
    });

    await expect(
      service.create('user-1', 'listing-1', {
        reason: ListingReportReason.SCAM,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('creates a report against an approved third-party listing', async () => {
    (prisma.listing.findFirst as jest.Mock).mockResolvedValue({
      id: 'listing-1',
      ownerId: 'owner-1',
    });
    (prisma.listingReport.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.listingReport.count as jest.Mock).mockResolvedValue(0);
    (prisma.listingReport.create as jest.Mock).mockResolvedValue({
      id: 'report-1',
    });

    await service.create('user-1', 'listing-1', {
      reason: ListingReportReason.MISLEADING,
      details: 'La description semble trompeuse.',
    });

    expect(prisma.listingReport.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          listingId: 'listing-1',
          reporterId: 'user-1',
          reason: ListingReportReason.MISLEADING,
          details: 'La description semble trompeuse.',
        },
      }),
    );
  });

  const revision = new Date('2026-01-01T00:00:00Z');
  function report(status: ListingReportStatus = ListingReportStatus.OPEN, availabilityStatus: ListingAvailabilityStatus = ListingAvailabilityStatus.AVAILABLE, listingStatus: ListingStatus = ListingStatus.APPROVED) {
    return {
      id: 'report-1', listingId: 'listing-1', reason: ListingReportReason.PROHIBITED,
      status, updatedAt: revision,
      listing: { id: 'listing-1', title: 'Fixture', status: listingStatus, availabilityStatus, updatedAt: revision },
    };
  }

  it('rejects a missing report', async () => {
    (prisma.listingReport.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(service.review('missing', 'moderator-1', { status: ListingReportStatus.REVIEWED })).rejects.toThrow('Listing report not found');
  });

  it.each([ListingAvailabilityStatus.RESERVED, ListingAvailabilityStatus.COMPLETED])('refuses ACTIONED for %s listings', async availability => {
    (prisma.listingReport.findUnique as jest.Mock).mockResolvedValue(report(ListingReportStatus.OPEN, availability));
    await expect(service.review('report-1', 'moderator-1', { status: ListingReportStatus.ACTIONED })).rejects.toThrow('A reserved or completed listing cannot be removed through report moderation');
    expect(tx.listing.updateMany).not.toHaveBeenCalled();
    expect(tx.moderationDecision.create).not.toHaveBeenCalled();
  });

  it('ACTIONED claims the exact available listing and records reviewer identity atomically', async () => {
    (prisma.listingReport.findUnique as jest.Mock).mockResolvedValue(report());
    tx.listingReport.findUniqueOrThrow.mockResolvedValue({ id: 'report-1', status: ListingReportStatus.ACTIONED });
    await service.review('report-1', 'moderator-1', { status: ListingReportStatus.ACTIONED });
    expect(tx.listing.updateMany).toHaveBeenCalledWith({
      where: { id: 'listing-1', status: ListingStatus.APPROVED, availabilityStatus: ListingAvailabilityStatus.AVAILABLE, updatedAt: revision },
      data: { status: ListingStatus.REJECTED, moderationReason: 'Retirée après signalement: PROHIBITED', updatedAt: expect.any(Date) },
    });
    expect(tx.listingReport.updateMany).toHaveBeenCalledWith({
      where: { id: 'report-1', status: ListingReportStatus.OPEN, updatedAt: revision },
      data: { status: ListingReportStatus.ACTIONED, reviewerId: 'moderator-1', reviewedAt: expect.any(Date), updatedAt: expect.any(Date) },
    });
    expect(tx.moderationDecision.create).toHaveBeenCalledWith({
      data: { listingId: 'listing-1', reportId: 'report-1', actorId: 'moderator-1', action: ModerationDecisionAction.REPORT_ACTIONED, beforeState: ListingReportStatus.OPEN, afterState: ListingReportStatus.ACTIONED, reasonCode: ListingReportReason.PROHIBITED, reviewedUpdatedAt: revision },
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it.each([
    [ListingReportStatus.REVIEWED, ModerationDecisionAction.REPORT_REVIEWED],
    [ListingReportStatus.DISMISSED, ModerationDecisionAction.REPORT_DISMISSED],
  ] as const)('records %s without modifying the listing', async (status, action) => {
    (prisma.listingReport.findUnique as jest.Mock).mockResolvedValue(report());
    await service.review('report-1', 'moderator-1', { status });
    expect(tx.listing.updateMany).not.toHaveBeenCalled();
    expect(tx.moderationDecision.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action, afterState: status }),
    }));
  });

  it('does not withdraw a listing that was already nonpublic', async () => {
    (prisma.listingReport.findUnique as jest.Mock).mockResolvedValue(report(ListingReportStatus.OPEN, ListingAvailabilityStatus.AVAILABLE, ListingStatus.REJECTED));
    await service.review('report-1', 'moderator-1', { status: ListingReportStatus.ACTIONED });
    expect(tx.listing.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { updatedAt: revision } }));
    expect(tx.moderationDecision.create).toHaveBeenCalledTimes(1);
  });

  it('returns an identical replay without creating a second decision', async () => {
    const row = report(ListingReportStatus.REVIEWED);
    (prisma.listingReport.findUnique as jest.Mock).mockResolvedValue(row);
    await expect(service.review('report-1', 'moderator-2', { status: ListingReportStatus.REVIEWED })).resolves.toEqual(row);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a replay whose state has changed during the read', async () => {
    (prisma.listingReport.findUnique as jest.Mock).mockResolvedValueOnce(report(ListingReportStatus.REVIEWED)).mockResolvedValueOnce(null);
    await expect(service.review('report-1', 'moderator-1', { status: ListingReportStatus.REVIEWED })).rejects.toBeInstanceOf(ConflictException);
  });

  it('does not permit OPEN as a moderation decision', async () => {
    (prisma.listingReport.findUnique as jest.Mock).mockResolvedValue(report(ListingReportStatus.REVIEWED));
    await expect(service.review('report-1', 'moderator-1', { status: ListingReportStatus.OPEN })).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects a stale listing claim before updating the report', async () => {
    (prisma.listingReport.findUnique as jest.Mock).mockResolvedValue(report());
    tx.listing.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.review('report-1', 'moderator-1', { status: ListingReportStatus.ACTIONED })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.listingReport.updateMany).not.toHaveBeenCalled();
    expect(tx.moderationDecision.create).not.toHaveBeenCalled();
  });

  it('rejects a stale report claim without adding an audit row', async () => {
    (prisma.listingReport.findUnique as jest.Mock).mockResolvedValue(report());
    tx.listingReport.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.review('report-1', 'moderator-1', { status: ListingReportStatus.DISMISSED })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.moderationDecision.create).not.toHaveBeenCalled();
  });

  it('propagates an audit insert failure inside the transaction', async () => {
    (prisma.listingReport.findUnique as jest.Mock).mockResolvedValue(report());
    tx.moderationDecision.create.mockRejectedValueOnce(new Error('audit failed'));
    await expect(service.review('report-1', 'moderator-1', { status: ListingReportStatus.ACTIONED })).rejects.toThrow('audit failed');
    expect(tx.listingReport.findUniqueOrThrow).not.toHaveBeenCalled();
  });
});
