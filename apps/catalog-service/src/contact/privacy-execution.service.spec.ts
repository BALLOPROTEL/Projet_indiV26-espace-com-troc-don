import { BadGatewayException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ContactStatus,
  ContactSubject,
  PrivacyAction,
  PrivacyExecutionStatus,
} from '../../generated/prisma';
import type { PrismaService } from '../prisma/prisma.service';
import type { ObjectStorageService } from '../storage/object-storage.service';
import { PrivacyExecutionService } from './privacy-execution.service';

describe('PrivacyExecutionService', () => {
  const audit = { updateMany: jest.fn() };
  const tx = {
    listingImage: { deleteMany: jest.fn() },
    listingTradeWish: { deleteMany: jest.fn() },
    listing: { updateMany: jest.fn() },
    listingFavorite: { deleteMany: jest.fn() },
    moderationDecision: audit,
    contactMessage: { updateMany: jest.fn() },
    privacyExecution: { updateMany: jest.fn(), update: jest.fn() },
    $queryRaw: jest.fn(), $executeRaw: jest.fn(),
  };
  const prisma = {
    $transaction: jest.fn(async (callback: (value: typeof tx) => Promise<unknown>) => callback(tx)),
    listing: {
      count: jest.fn(),
      updateMany: jest.fn(),
      findMany: jest.fn(),
    },
    contactMessage: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    privacyExecution: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  } as unknown as PrismaService;

  const config = {
    get: jest.fn((key: string) => {
      const values: Record<string, string> = {
        INTERNAL_SERVICE_TOKEN: 'internal-test-token-long-enough',
        MARKETPLACE_INTERNAL_URL: 'http://marketplace:3102',
        NOTIFICATION_INTERNAL_URL: 'http://notification:3103',
        COMMERCE_INTERNAL_URL: 'http://commerce:3104',
      };
      return values[key];
    }),
  } as unknown as ConfigService;

  const storage = {
    deleteObjects: jest.fn(),
  } as unknown as ObjectStorageService;

  const service = new PrivacyExecutionService(
    prisma,
    config,
    storage,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.listing.count as jest.Mock).mockResolvedValue(0);
  });

  it('refuses a normal contact message that is not a privacy anonymization request', async () => {
    (prisma.contactMessage.findUnique as jest.Mock).mockResolvedValue({
      id: 'contact-1',
      userId: 'user-sub-1',
      subject: ContactSubject.ACCOUNT,
      privacyAction: null,
      status: ContactStatus.NEW,
    });

    await expect(
      service.execute('contact-1', 'admin-sub'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('blocks anonymization before any mutation when the account owns a reserved listing', async () => {
    (prisma.contactMessage.findUnique as jest.Mock).mockResolvedValue({
      id: 'contact-reserved',
      userId: 'user-sub-1',
      subject: ContactSubject.PRIVACY,
      privacyAction: PrivacyAction.ANONYMIZE,
      status: ContactStatus.NEW,
    });
    (prisma.privacyExecution.findUnique as jest.Mock)
      .mockResolvedValue(null);
    (prisma.listing.count as jest.Mock).mockResolvedValue(1);

    await expect(
      service.execute('contact-reserved', 'admin-sub'),
    ).rejects.toThrow(
      'Reserved listings must be completed or released before anonymization',
    );

    expect(prisma.privacyExecution.create).not.toHaveBeenCalled();
    expect(prisma.privacyExecution.update).not.toHaveBeenCalled();
    expect(prisma.contactMessage.update).not.toHaveBeenCalled();
    expect(storage.deleteObjects).not.toHaveBeenCalled();
  });

  it('refuses a redacted request without a completed or recoverable execution', async () => {
    (prisma.contactMessage.findUnique as jest.Mock).mockResolvedValue({
      id: 'contact-redacted',
      userId: null,
      subject: ContactSubject.PRIVACY,
      privacyAction: PrivacyAction.ANONYMIZE,
      status: ContactStatus.CLOSED,
    });
    (prisma.privacyExecution.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(service.execute('contact-redacted', 'admin-sub')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.listing.count).not.toHaveBeenCalled();
    expect(prisma.privacyExecution.create).not.toHaveBeenCalled();
    expect(storage.deleteObjects).not.toHaveBeenCalled();
  });

  it('returns an already completed execution without calling remote services again', async () => {
    const completed = {
      id: 'privacy-1',
      contactMessageId: 'contact-1',
      originalUserId: null,
      catalogReplacementId:
        'anon-catalog-00000000-0000-4000-8000-000000000001',
      marketplaceReplacementId:
        'anon-marketplace-00000000-0000-4000-8000-000000000002',
      commerceReplacementId:
        'anon-commerce-00000000-0000-4000-8000-000000000003',
      reviewerId: 'admin-sub',
      status: PrivacyExecutionStatus.COMPLETED,
      lastError: null,
      completedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    (prisma.contactMessage.findUnique as jest.Mock).mockResolvedValue({
      id: 'contact-1',
      userId: null,
      subject: ContactSubject.PRIVACY,
      privacyAction: PrivacyAction.ANONYMIZE,
      status: ContactStatus.CLOSED,
    });
    (prisma.privacyExecution.findUnique as jest.Mock)
      .mockResolvedValue(completed);

    await expect(
      service.execute('contact-1', 'admin-sub'),
    ).resolves.toEqual({
      execution: completed,
      catalog: {
        listingsAnonymized: 0,
        favoritesRemoved: 0,
        reportsAnonymized: 0,
        contactMessagesRedacted: 0,
      },
      identityDeletionRequired: false,
      alreadyCompleted: true,
    });

    expect(prisma.privacyExecution.create).not.toHaveBeenCalled();
    expect(prisma.privacyExecution.update).not.toHaveBeenCalled();
    expect(prisma.listing.count).not.toHaveBeenCalled();
    expect(storage.deleteObjects).not.toHaveBeenCalled();
  });
  describe('moderation audit in the complete privacy execution', () => {
    const sourceId = 'user-sub-1';
    const replacementId = 'anon-catalog-fixture';
    const execution = {
      id: 'privacy-audit-1', originalUserId: sourceId,
      catalogReplacementId: replacementId,
      marketplaceReplacementId: 'anon-marketplace-fixture',
      commerceReplacementId: 'anon-commerce-fixture',
      status: PrivacyExecutionStatus.PENDING,
    };

    beforeEach(() => {
      (prisma.contactMessage.findUnique as jest.Mock).mockResolvedValue({
        id: 'contact-audit', userId: sourceId, subject: ContactSubject.PRIVACY,
        privacyAction: PrivacyAction.ANONYMIZE, status: ContactStatus.NEW,
      });
      (prisma.privacyExecution.findUnique as jest.Mock).mockResolvedValue(execution);
      (prisma.listing.findMany as jest.Mock).mockResolvedValue([
        { id: 'listing-owned', images: [{ objectKey: 'fixture/object.png' }] },
      ]);
      tx.$queryRaw.mockResolvedValue([{ present: true }]);
      tx.$executeRaw.mockResolvedValue(1);
      tx.listing.updateMany.mockResolvedValue({ count: 1 });
      tx.listingFavorite.deleteMany.mockResolvedValue({ count: 1 });
      tx.contactMessage.updateMany.mockResolvedValue({ count: 1 });
      tx.privacyExecution.update.mockResolvedValue({ ...execution, status: PrivacyExecutionStatus.COMPLETED });
      audit.updateMany.mockResolvedValue({ count: 1 });
      jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
        new Response(JSON.stringify(String(url).endsWith('/preflight') ? { canAnonymize: true } : {}), { status: 200 }),
      );
    });

    afterEach(() => jest.restoreAllMocks());

    it('redacts reasons and replaces the actor in the same Catalog transaction', async () => {
      const result = await service.execute('contact-audit', sourceId);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(audit.updateMany).toHaveBeenNthCalledWith(1, {
        where: { OR: [{ actorId: sourceId }, { listingId: { in: ['listing-owned'] } }] },
        data: { reasonText: null },
      });
      expect(audit.updateMany).toHaveBeenNthCalledWith(2, {
        where: { actorId: sourceId }, data: { actorId: replacementId },
      });
      expect(tx.privacyExecution.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ status: PrivacyExecutionStatus.COMPLETED, reviewerId: replacementId }),
      }));
      expect(storage.deleteObjects).toHaveBeenCalledWith(['fixture/object.png']);
      expect(result.identityDeletionRequired).toBe(false);
    });

    it('marks execution failed rather than completed when audit redaction fails', async () => {
      audit.updateMany.mockRejectedValueOnce(new Error('Audit redaction failed'));
      await expect(service.execute('contact-audit', 'admin-sub')).rejects.toBeInstanceOf(BadGatewayException);
      expect(tx.privacyExecution.update).not.toHaveBeenCalled();
      expect(prisma.privacyExecution.update).toHaveBeenLastCalledWith({
        where: { id: execution.id },
        data: { status: PrivacyExecutionStatus.FAILED, lastError: 'Audit redaction failed' },
      });
    });

    it('also redacts decisions made by a moderator with no owned listings', async () => {
      (prisma.listing.findMany as jest.Mock).mockResolvedValue([]);
      await service.execute('contact-audit', 'admin-sub');
      expect(audit.updateMany).toHaveBeenNthCalledWith(1, {
        where: { OR: [{ actorId: sourceId }, { listingId: { in: [] } }] },
        data: { reasonText: null },
      });
      expect(audit.updateMany).toHaveBeenNthCalledWith(2, {
        where: { actorId: sourceId }, data: { actorId: replacementId },
      });
      expect(tx.listingImage.deleteMany).not.toHaveBeenCalled();
    });
  });

});
