import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ProposalStatus, ProposalType } from '../../generated/prisma';
import { CatalogClientService } from '../catalog/catalog-client.service';
import {
  CatalogListingSnapshot,
  ListingAvailabilityStatus,
  ListingOperationType,
  ListingStatus,
} from '../catalog/catalog-contract';
import { MarketplaceRulesService } from '../marketplace/marketplace-rules.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProposalsService } from './proposals.service';

describe('ProposalsService', () => {
  const proposalApi = {
    create: jest.fn(),
    count: jest.fn(),
    findMany: jest.fn(),
    findUnique: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    updateMany: jest.fn(),
    updateManyAndReturn: jest.fn(),
  };
  const transactionApi = {
    create: jest.fn(),
  };
  const conversationApi = {
    create: jest.fn(),
  };
  const outboxApi = {
    create: jest.fn(),
    createMany: jest.fn(),
  };
  const tx = {
    proposal: proposalApi,
    marketplaceTransaction: transactionApi,
    conversation: conversationApi,
    marketplaceOutboxEvent: outboxApi,
  };
  const prisma = {
    proposal: proposalApi,
    $transaction: jest.fn(
      async (callback: (value: typeof tx) => Promise<unknown>) => callback(tx),
    ),
  } as unknown as PrismaService;
  const catalog = {
    getListing: jest.fn(),
    getOwnerListingIds: jest.fn(),
    reserveListing: jest.fn(),
    releaseListing: jest.fn(),
  } as unknown as CatalogClientService;
  const rules = new MarketplaceRulesService();
  const service = new ProposalsService(
    prisma,
    catalog,
    rules,
  );

  const listing = (
    overrides: Partial<CatalogListingSnapshot> = {},
  ): CatalogListingSnapshot => ({
    id: 'target-1',
    ownerId: 'owner-1',
    operationType: ListingOperationType.DONATION,
    status: ListingStatus.APPROVED,
    availabilityStatus: ListingAvailabilityStatus.AVAILABLE,
    ...overrides,
  });

  const proposal = (overrides: Record<string, unknown> = {}) => ({
    id: 'proposal-1',
    targetListingId: 'target-1',
    requesterId: 'requester-1',
    type: ProposalType.DONATION_REQUEST,
    offeredListingId: null,
    message: null,
    status: ProposalStatus.PENDING,
    resolvedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    proposalApi.count.mockResolvedValue(0);
    proposalApi.create.mockImplementation(async ({ data }) => ({
      id: 'proposal-1',
      ...data,
    }));
    proposalApi.updateMany.mockResolvedValue({ count: 1 });
    proposalApi.updateManyAndReturn.mockResolvedValue([]);
    outboxApi.create.mockResolvedValue({});
    outboxApi.createMany.mockResolvedValue({ count: 0 });
    transactionApi.create.mockImplementation(async ({ data }) => ({
      id: 'tx-1',
      ...data,
    }));
    conversationApi.create.mockResolvedValue({
      id: 'conversation-1',
    });
    (catalog.reserveListing as jest.Mock).mockResolvedValue({});
    (catalog.releaseListing as jest.Mock).mockResolvedValue({});
  });

  it('creates a donation request after Catalog validation', async () => {
    (catalog.getListing as jest.Mock).mockResolvedValue(listing());

    const result = await service.create('requester-1', {
      targetListingId: 'target-1',
      type: ProposalType.DONATION_REQUEST,
      message: ' Je suis intéressé. ',
    });

    expect(catalog.getListing).toHaveBeenCalledWith('target-1');
    expect(proposalApi.create).toHaveBeenCalledWith({
      data: {
        targetListingId: 'target-1',
        requesterId: 'requester-1',
        type: ProposalType.DONATION_REQUEST,
        offeredListingId: null,
        message: 'Je suis intéressé.',
      },
    });
    expect(result.id).toBe('proposal-1');
    expect(conversationApi.create).toHaveBeenCalledWith({
      data: {
        proposalId: 'proposal-1',
        ownerId: 'owner-1',
        requesterId: 'requester-1',
        messages: {
          create: {
            senderId: 'requester-1',
            body: 'Je suis intéressé.',
          },
        },
      },
    });
    expect(outboxApi.create).toHaveBeenCalledTimes(1);
    expect(outboxApi.create).toHaveBeenCalledWith({
      data: {
        eventId: expect.stringMatching(/^[0-9a-f-]{36}$/i),
        type: 'proposal.created',
        occurredAt: expect.any(Date),
        payload: {
          proposalId: 'proposal-1',
          targetListingId: 'target-1',
          requesterId: 'requester-1',
          ownerId: 'owner-1',
          proposalType: ProposalType.DONATION_REQUEST,
          offeredListingId: null,
        },
      },
    });
  });

  it('rate-limits proposal creation per authenticated requester', async () => {
    proposalApi.count.mockResolvedValue(10);

    await expect(
      service.create('requester-1', {
        targetListingId: 'target-1',
        type: ProposalType.DONATION_REQUEST,
      }),
    ).rejects.toMatchObject({ status: 429 });

    expect(proposalApi.count).toHaveBeenCalledWith({
      where: {
        requesterId: 'requester-1',
        createdAt: { gte: expect.any(Date) },
      },
    });
    expect(catalog.getListing).not.toHaveBeenCalled();
    expect(proposalApi.create).not.toHaveBeenCalled();
    expect(outboxApi.create).not.toHaveBeenCalled();
  });

  it('rejects an offered listing on donation requests', async () => {
    (catalog.getListing as jest.Mock).mockResolvedValue(listing());

    await expect(
      service.create('requester-1', {
        targetListingId: 'target-1',
        type: ProposalType.DONATION_REQUEST,
        offeredListingId: 'offer-1',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates a trade offer only with a valid requester listing', async () => {
    (catalog.getListing as jest.Mock)
      .mockResolvedValueOnce(
        listing({ operationType: ListingOperationType.TRADE }),
      )
      .mockResolvedValueOnce(
        listing({
          id: 'offer-1',
          ownerId: 'requester-1',
          operationType: ListingOperationType.TRADE,
        }),
      );

    await service.create('requester-1', {
      targetListingId: 'target-1',
      offeredListingId: 'offer-1',
      type: ProposalType.TRADE_OFFER,
    });

    expect(catalog.getListing).toHaveBeenNthCalledWith(1, 'target-1');
    expect(catalog.getListing).toHaveBeenNthCalledWith(2, 'offer-1');
    expect(proposalApi.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: ProposalType.TRADE_OFFER,
        offeredListingId: 'offer-1',
      }),
    });
    expect(outboxApi.create).toHaveBeenCalledTimes(1);
    expect(outboxApi.create).toHaveBeenCalledWith({
      data: {
        eventId: expect.any(String),
        type: 'proposal.created',
        occurredAt: expect.any(Date),
        payload: {
          proposalId: 'proposal-1',
          targetListingId: 'target-1',
          requesterId: 'requester-1',
          ownerId: 'owner-1',
          proposalType: ProposalType.TRADE_OFFER,
          offeredListingId: 'offer-1',
        },
      },
    });
  });

  it('propagates a failed creation outbox insert without direct publishing', async () => {
    (catalog.getListing as jest.Mock).mockResolvedValue(listing());
    outboxApi.create.mockRejectedValueOnce(new Error('Outbox insert failed'));

    await expect(service.create('requester-1', {
      targetListingId: 'target-1',
      type: ProposalType.DONATION_REQUEST,
    })).rejects.toThrow('Outbox insert failed');

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(proposalApi.create).toHaveBeenCalledTimes(1);
    expect(conversationApi.create).toHaveBeenCalledTimes(1);
    expect(outboxApi.create).toHaveBeenCalledTimes(1);
  });

  it('does not enqueue creation when conversation creation fails', async () => {
    (catalog.getListing as jest.Mock).mockResolvedValue(listing());
    conversationApi.create.mockRejectedValueOnce(new Error('Conversation insert failed'));

    await expect(service.create('requester-1', {
      targetListingId: 'target-1',
      type: ProposalType.DONATION_REQUEST,
    })).rejects.toThrow('Conversation insert failed');

    expect(outboxApi.create).not.toHaveBeenCalled();
  });

  it('rejects an invalid proposal type before persistence', async () => {
    await expect(
      service.create('requester-1', {
        targetListingId: 'target-1',
        type: 'INVALID',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(catalog.getListing).not.toHaveBeenCalled();
    expect(proposalApi.create).not.toHaveBeenCalled();
    expect(outboxApi.create).not.toHaveBeenCalled();
  });

  it('lists proposals created by the authenticated requester', async () => {
    proposalApi.findMany.mockResolvedValue([]);

    await service.findMine('requester-1');

    expect(proposalApi.findMany).toHaveBeenCalledWith({
      where: { requesterId: 'requester-1' },
      orderBy: { createdAt: 'desc' },
    });
  });


  it('returns received proposals solely for target listing IDs owned by actor', async () => {
    (catalog.getOwnerListingIds as jest.Mock).mockResolvedValue(['item-a', 'item-b']);
    proposalApi.findMany.mockResolvedValue([]);

    await service.findReceived('owner-1');

    expect(catalog.getOwnerListingIds).toHaveBeenCalledWith('owner-1');
    expect(proposalApi.findMany).toHaveBeenCalledWith({
      where: { targetListingId: { in: ['item-a', 'item-b'] } },
      orderBy: { createdAt: 'desc' },
    });
  });

  it('never queries proposals when the actor owns no listings', async () => {
    (catalog.getOwnerListingIds as jest.Mock).mockResolvedValue([]);
    await expect(service.findReceived('owner-1')).resolves.toEqual([]);
    expect(proposalApi.findMany).not.toHaveBeenCalled();
  });

  it('rejects a pending proposal owned by actor without reserving Catalog', async () => {
    proposalApi.findUnique.mockResolvedValue(proposal());
    proposalApi.findUniqueOrThrow.mockResolvedValue(
      proposal({ status: ProposalStatus.REJECTED }),
    );
    (catalog.getListing as jest.Mock).mockResolvedValue(listing());

    const result = await service.reject('proposal-1', 'owner-1');

    expect(result.status).toBe(ProposalStatus.REJECTED);
    expect(proposalApi.updateMany).toHaveBeenCalledWith({
      where: { id: 'proposal-1', status: ProposalStatus.PENDING },
      data: { status: ProposalStatus.REJECTED, resolvedAt: expect.any(Date) },
    });
    expect(catalog.reserveListing).not.toHaveBeenCalled();
    expect(outboxApi.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventId: expect.any(String),
        type: 'proposal.rejected',
        occurredAt: expect.any(Date),
        payload: expect.objectContaining({
          proposalId: 'proposal-1',
          ownerId: 'owner-1',
          requesterId: 'requester-1',
        }),
      }),
    });
  });

  it('prevents non-owners from rejecting a proposal', async () => {
    proposalApi.findUnique.mockResolvedValue(proposal());
    (catalog.getListing as jest.Mock).mockResolvedValue(listing());

    await expect(service.reject('proposal-1', 'stranger'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(proposalApi.updateMany).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown proposal', async () => {
    proposalApi.findUnique.mockResolvedValue(null);
    await expect(service.reject('missing', 'owner-1'))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns 409 if another action already resolved the proposal', async () => {
    proposalApi.findUnique.mockResolvedValue(proposal());
    proposalApi.updateMany.mockResolvedValue({ count: 0 });
    (catalog.getListing as jest.Mock).mockResolvedValue(listing());
    await expect(service.reject('proposal-1', 'owner-1'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(outboxApi.create).not.toHaveBeenCalled();
  });

  it('surfaces a failed outbox insert instead of a silent rejection', async () => {
    proposalApi.findUnique.mockResolvedValue(proposal());
    (catalog.getListing as jest.Mock).mockResolvedValue(listing());
    outboxApi.create.mockRejectedValueOnce(new Error('PostgreSQL outbox unavailable'));
    await expect(service.reject('proposal-1', 'owner-1'))
      .rejects.toThrow('PostgreSQL outbox unavailable');
  });

  it('accepts a donation proposal and creates a transaction', async () => {
    proposalApi.findUnique.mockResolvedValue(proposal());
    (catalog.getListing as jest.Mock).mockResolvedValue(listing());

    const result = await service.accept('proposal-1', 'owner-1');

    expect(catalog.reserveListing).toHaveBeenCalledWith('target-1');
    expect(transactionApi.create).toHaveBeenCalledWith({
      data: {
        proposalId: 'proposal-1',
        targetListingId: 'target-1',
        offeredListingId: null,
        ownerId: 'owner-1',
        requesterId: 'requester-1',
      },
    });
    expect(result.id).toBe('tx-1');
    expect(outboxApi.createMany).not.toHaveBeenCalled();
    expect(outboxApi.create).toHaveBeenCalledTimes(1);
    expect(outboxApi.create).toHaveBeenCalledWith({
      data: {
        eventId: expect.any(String),
        type: 'proposal.accepted',
        occurredAt: expect.any(Date),
        payload: {
          proposalId: 'proposal-1',
          transactionId: 'tx-1',
          targetListingId: 'target-1',
          offeredListingId: null,
          ownerId: 'owner-1',
          requesterId: 'requester-1',
        },
      },
    });
    expect(catalog.releaseListing).not.toHaveBeenCalled();
  });

  it('atomically enqueues events for all proposals auto-rejected on acceptance', async () => {
    proposalApi.findUnique.mockResolvedValue(proposal());
    (catalog.getListing as jest.Mock).mockResolvedValue(listing());
    proposalApi.updateManyAndReturn.mockResolvedValue([
      { id: 'proposal-2', targetListingId: 'target-1', requesterId: 'requester-2' },
      { id: 'proposal-3', targetListingId: 'target-1', requesterId: 'requester-3' },
    ]);

    await service.accept('proposal-1', 'owner-1');

    expect(proposalApi.updateManyAndReturn).toHaveBeenCalledWith({
      where: {
        id: { not: 'proposal-1' },
        targetListingId: 'target-1',
        status: ProposalStatus.PENDING,
      },
      data: {
        status: ProposalStatus.REJECTED,
        resolvedAt: expect.any(Date),
      },
      select: { id: true, targetListingId: true, requesterId: true },
    });
    const entries = outboxApi.createMany.mock.calls[0][0].data;
    expect(entries).toHaveLength(2);
    expect(entries.map((item: { payload: { proposalId: string } }) => item.payload.proposalId))
      .toEqual(['proposal-2', 'proposal-3']);
    expect(entries[0]).toEqual(expect.objectContaining({
      eventId: expect.any(String),
      type: 'proposal.rejected',
      occurredAt: expect.any(Date),
      payload: {
        proposalId: 'proposal-2',
        targetListingId: 'target-1',
        requesterId: 'requester-2',
        ownerId: 'owner-1',
      },
    }));
    expect(entries[1].eventId).not.toBe(entries[0].eventId);
    expect(outboxApi.create).toHaveBeenCalledTimes(1);
    const acceptedEvent = outboxApi.create.mock.calls[0][0].data;
    expect(acceptedEvent.type).toBe('proposal.accepted');
    expect(new Set([acceptedEvent.eventId, ...entries.map((item: { eventId: string }) => item.eventId)]).size).toBe(3);
  });

  it('enqueues acceptance with the offered listing for a trade', async () => {
    proposalApi.findUnique.mockResolvedValue(proposal({
      type: ProposalType.TRADE_OFFER, offeredListingId: 'offer-1',
    }));
    (catalog.getListing as jest.Mock)
      .mockResolvedValueOnce(listing({ operationType: ListingOperationType.TRADE }))
      .mockResolvedValueOnce(listing({
        id: 'offer-1', ownerId: 'requester-1', operationType: ListingOperationType.TRADE,
      }));

    await service.accept('proposal-1', 'owner-1');

    expect(catalog.reserveListing).toHaveBeenNthCalledWith(1, 'target-1');
    expect(catalog.reserveListing).toHaveBeenNthCalledWith(2, 'offer-1');
    expect(outboxApi.create).toHaveBeenCalledWith({
      data: {
        eventId: expect.any(String), type: 'proposal.accepted', occurredAt: expect.any(Date),
        payload: {
          proposalId: 'proposal-1', transactionId: 'tx-1', targetListingId: 'target-1',
          offeredListingId: 'offer-1', ownerId: 'owner-1', requesterId: 'requester-1',
        },
      },
    });
    expect(catalog.releaseListing).not.toHaveBeenCalled();
  });

  it('propagates acceptance outbox failure and compensates both trade reservations', async () => {
    proposalApi.findUnique.mockResolvedValue(proposal({
      type: ProposalType.TRADE_OFFER, offeredListingId: 'offer-1',
    }));
    (catalog.getListing as jest.Mock)
      .mockResolvedValueOnce(listing({ operationType: ListingOperationType.TRADE }))
      .mockResolvedValueOnce(listing({
        id: 'offer-1', ownerId: 'requester-1', operationType: ListingOperationType.TRADE,
      }));
    outboxApi.create.mockRejectedValueOnce(new Error('Acceptance outbox unavailable'));

    await expect(service.accept('proposal-1', 'owner-1')).rejects.toThrow('Acceptance outbox unavailable');

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(transactionApi.create).toHaveBeenCalledTimes(1);
    expect(outboxApi.create).toHaveBeenCalledTimes(1);
    expect(catalog.releaseListing).toHaveBeenNthCalledWith(1, 'offer-1');
    expect(catalog.releaseListing).toHaveBeenNthCalledWith(2, 'target-1');
  });

  it('does not enqueue acceptance when the transaction insert fails', async () => {
    proposalApi.findUnique.mockResolvedValue(proposal());
    (catalog.getListing as jest.Mock).mockResolvedValue(listing());
    transactionApi.create.mockRejectedValueOnce(new Error('Transaction insert failed'));

    await expect(service.accept('proposal-1', 'owner-1')).rejects.toThrow('Transaction insert failed');

    expect(outboxApi.create).not.toHaveBeenCalled();
    expect(catalog.releaseListing).toHaveBeenCalledWith('target-1');
  });

  it('does not enqueue acceptance or automatic rejection after a lost proposal claim', async () => {
    proposalApi.findUnique.mockResolvedValue(proposal());
    (catalog.getListing as jest.Mock).mockResolvedValue(listing());
    proposalApi.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(service.accept('proposal-1', 'owner-1')).rejects.toBeInstanceOf(ConflictException);

    expect(transactionApi.create).not.toHaveBeenCalled();
    expect(outboxApi.create).not.toHaveBeenCalled();
    expect(outboxApi.createMany).not.toHaveBeenCalled();
    expect(catalog.releaseListing).toHaveBeenCalledWith('target-1');
  });

  it('prevents a non-owner from accepting a proposal', async () => {
    proposalApi.findUnique.mockResolvedValue(proposal());
    (catalog.getListing as jest.Mock).mockResolvedValue(listing());

    await expect(
      service.accept('proposal-1', 'someone-else'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(catalog.reserveListing).not.toHaveBeenCalled();
  });

  it('releases the target when trade counterpart reservation fails', async () => {
    proposalApi.findUnique.mockResolvedValue(
      proposal({
        type: ProposalType.TRADE_OFFER,
        offeredListingId: 'offer-1',
      }),
    );
    (catalog.getListing as jest.Mock)
      .mockResolvedValueOnce(
        listing({ operationType: ListingOperationType.TRADE }),
      )
      .mockResolvedValueOnce(
        listing({
          id: 'offer-1',
          ownerId: 'requester-1',
          operationType: ListingOperationType.TRADE,
        }),
      );
    (catalog.reserveListing as jest.Mock)
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('reservation conflict'));

    await expect(
      service.accept('proposal-1', 'owner-1'),
    ).rejects.toThrow('reservation conflict');

    expect(catalog.releaseListing).toHaveBeenCalledWith('target-1');
  });
});
