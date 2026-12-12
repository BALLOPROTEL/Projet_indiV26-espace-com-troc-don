import { MarketplaceTransactionStatus } from '../../generated/prisma';
import { CatalogClientService } from '../catalog/catalog-client.service';
import { MarketplaceRulesService } from '../marketplace/marketplace-rules.service';
import { PrismaService } from '../prisma/prisma.service';
import { TransactionsService } from './transactions.service';

describe('TransactionsService', () => {
  const transactionApi = {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  };
  const outboxApi = { create: jest.fn() };
  const tx = { marketplaceTransaction: transactionApi, marketplaceOutboxEvent: outboxApi };
  const prisma = {
    marketplaceTransaction: transactionApi,
    $transaction: jest.fn(async (callback: (value: typeof tx) => Promise<unknown>) => callback(tx)),
  } as unknown as PrismaService;
  const catalog = {
    completeListing: jest.fn(),
  } as unknown as CatalogClientService;
  const rules = new MarketplaceRulesService();
  const service = new TransactionsService(
    prisma,
    catalog,
    rules,
  );

  const baseTransaction = {
    id: 'tx-1',
    proposalId: 'proposal-1',
    targetListingId: 'target-1',
    offeredListingId: null,
    ownerId: 'owner-1',
    requesterId: 'requester-1',
    status: MarketplaceTransactionStatus.IN_PROGRESS,
    ownerConfirmedAt: null,
    requesterConfirmedAt: null,
    completedAt: null,
    cancelledAt: null,
    createdAt: new Date('2026-10-06T19:00:00Z'),
    updatedAt: new Date('2026-10-06T19:00:00Z'),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    transactionApi.updateMany.mockResolvedValue({ count: 1 });
    outboxApi.create.mockResolvedValue({});
  });

  it('records one participant confirmation without completing', async () => {
    const ownerConfirmedAt = new Date();
    transactionApi.findUnique
      .mockResolvedValueOnce(baseTransaction)
      .mockResolvedValueOnce({ ...baseTransaction, ownerConfirmedAt });
    transactionApi.update.mockResolvedValue({
      ...baseTransaction,
      ownerConfirmedAt,
    });

    const result = await service.confirm('tx-1', 'owner-1');

    expect(transactionApi.update).toHaveBeenCalledWith({
      where: { id: 'tx-1' },
      data: { ownerConfirmedAt: expect.any(Date) },
    });
    expect(transactionApi.updateMany).not.toHaveBeenCalled();
    expect(catalog.completeListing).not.toHaveBeenCalled();
    expect(outboxApi.create).not.toHaveBeenCalled();
    expect(result.status).toBe(MarketplaceTransactionStatus.IN_PROGRESS);
  });

  it('enqueues completion only after winning the conditional transition', async () => {
    const ownerConfirmedAt = new Date();
    const requesterConfirmedAt = new Date();
    const before = { ...baseTransaction, ownerConfirmedAt };
    const confirmed = {
      ...before,
      requesterConfirmedAt,
      offeredListingId: 'offer-1',
    };
    const completed = {
      ...confirmed,
      status: MarketplaceTransactionStatus.COMPLETED,
      completedAt: new Date(),
    };

    transactionApi.findUnique
      .mockResolvedValueOnce(before)
      .mockResolvedValueOnce(confirmed)
      .mockResolvedValueOnce(completed);
    transactionApi.update.mockResolvedValue(confirmed);
    (catalog.completeListing as jest.Mock).mockResolvedValue({});

    const result = await service.confirm('tx-1', 'requester-1');

    expect(catalog.completeListing).toHaveBeenNthCalledWith(1, 'target-1');
    expect(catalog.completeListing).toHaveBeenNthCalledWith(2, 'offer-1');
    expect(transactionApi.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'tx-1',
        status: MarketplaceTransactionStatus.IN_PROGRESS,
        ownerConfirmedAt: { not: null },
        requesterConfirmedAt: { not: null },
      },
      data: {
        status: MarketplaceTransactionStatus.COMPLETED,
        completedAt: expect.any(Date),
      },
    });
    expect(result.status).toBe(MarketplaceTransactionStatus.COMPLETED);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(outboxApi.create).toHaveBeenCalledTimes(1);
    expect(outboxApi.create).toHaveBeenCalledWith({
      data: {
        eventId: expect.any(String),
        type: 'transaction.completed',
        occurredAt: expect.any(Date),
        payload: {
          transactionId: 'tx-1',
          proposalId: 'proposal-1',
          targetListingId: 'target-1',
          offeredListingId: 'offer-1',
          ownerId: 'owner-1',
          requesterId: 'requester-1',
        },
      },
    });
  });

  it('does not enqueue when a concurrent request already completed it', async () => {
    const bothConfirmed = {
      ...baseTransaction,
      ownerConfirmedAt: new Date(),
      requesterConfirmedAt: new Date(),
    };
    const completed = {
      ...bothConfirmed,
      status: MarketplaceTransactionStatus.COMPLETED,
      completedAt: new Date(),
    };

    transactionApi.findUnique
      .mockResolvedValueOnce(bothConfirmed)
      .mockResolvedValueOnce(bothConfirmed)
      .mockResolvedValueOnce(completed);
    transactionApi.updateMany.mockResolvedValue({ count: 0 });
    (catalog.completeListing as jest.Mock).mockResolvedValue({});

    const result = await service.confirm('tx-1', 'owner-1');

    expect(result.status).toBe(MarketplaceTransactionStatus.COMPLETED);
    expect(outboxApi.create).not.toHaveBeenCalled();
  });

  it('propagates an outbox failure so the local completion transaction cannot commit', async () => {
    const confirmed = {
      ...baseTransaction,
      ownerConfirmedAt: new Date(),
      requesterConfirmedAt: new Date(),
    };
    transactionApi.findUnique
      .mockResolvedValueOnce(confirmed)
      .mockResolvedValueOnce(confirmed);
    (catalog.completeListing as jest.Mock).mockResolvedValue({});
    outboxApi.create.mockRejectedValueOnce(new Error('Outbox insert failed'));

    await expect(service.confirm('tx-1', 'owner-1')).rejects.toThrow('Outbox insert failed');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(transactionApi.updateMany).toHaveBeenCalledTimes(1);
    expect(outboxApi.create).toHaveBeenCalledTimes(1);
  });

  it('does not claim completion until both Catalog listings succeed and allows a retry', async () => {
    const confirmed = {
      ...baseTransaction,
      offeredListingId: 'offer-1',
      ownerConfirmedAt: new Date(),
      requesterConfirmedAt: new Date(),
    };
    const completed = {
      ...confirmed,
      status: MarketplaceTransactionStatus.COMPLETED,
      completedAt: new Date(),
    };
    transactionApi.findUnique.mockResolvedValue(confirmed);
    (catalog.completeListing as jest.Mock)
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('Catalog counterpart unavailable'));

    await expect(service.confirm('tx-1', 'owner-1')).rejects.toThrow('Catalog counterpart unavailable');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(outboxApi.create).not.toHaveBeenCalled();

    transactionApi.findUnique
      .mockResolvedValueOnce(confirmed)
      .mockResolvedValueOnce(confirmed)
      .mockResolvedValueOnce(completed);
    (catalog.completeListing as jest.Mock).mockResolvedValue({});
    await expect(service.confirm('tx-1', 'owner-1')).resolves.toEqual(completed);
    expect(catalog.completeListing).toHaveBeenNthCalledWith(3, 'target-1');
    expect(catalog.completeListing).toHaveBeenNthCalledWith(4, 'offer-1');
    expect(outboxApi.create).toHaveBeenCalledTimes(1);
  });

  it('lists transactions where the actor is a participant', async () => {
    transactionApi.findMany.mockResolvedValue([]);

    await service.findMine('owner-1');

    expect(transactionApi.findMany).toHaveBeenCalledWith({
      where: {
        OR: [{ ownerId: 'owner-1' }, { requesterId: 'owner-1' }],
      },
      orderBy: { createdAt: 'desc' },
    });
  });
});
