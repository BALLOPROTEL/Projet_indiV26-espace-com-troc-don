import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  Listing,
  ListingAvailabilityStatus,
  ListingOperationType,
  ListingStatus,
} from '../../generated/prisma';
import { MarketplaceRulesService } from '../marketplace/marketplace-rules.service';
import { PrismaService } from '../prisma/prisma.service';
import { ListingsService } from './listings.service';

describe('ListingsService', () => {
  const listingApi = {
    create: jest.fn(),
    count: jest.fn(),
    findMany: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  };

  const auditApi = { create: jest.fn(), findMany: jest.fn() };
  const tx = { listing: listingApi, moderationDecision: auditApi };
  const prisma = {
    listing: listingApi,
    moderationDecision: auditApi,
    $transaction: jest.fn(async (callback: (value: typeof tx) => Promise<unknown>) => callback(tx)),
  } as unknown as PrismaService;

  const rules = new MarketplaceRulesService();
  const service = new ListingsService(prisma, rules);

  const pendingListing: Listing = {
    id: 'listing-1',
    ownerId: 'owner-1',
    title: 'Lot de romans',
    description: 'Un lot de romans fantastiques en bon état.',
    operationType: ListingOperationType.TRADE,
    status: ListingStatus.PENDING,
    availabilityStatus: ListingAvailabilityStatus.AVAILABLE,
    moderationReason: null,
    category: null,
    city: null,
    condition: null,
    createdAt: new Date('2026-09-25T12:00:00Z'),
    updatedAt: new Date('2026-09-25T12:00:00Z'),
  };

  const wishes = [
    'Console',
    'Tablette',
    'Écran',
    'Clavier',
    'Casque',
  ];

  const richListing = (
    overrides: Record<string, unknown> = {},
  ) => ({
    ...pendingListing,
    images: Array.from({ length: 5 }, (_, position) => ({
      id: `image-${position}`,
      listingId: pendingListing.id,
      objectKey: `private/image-${position}.jpg`,
      mimeType: 'image/jpeg',
      sizeBytes: 100 + position,
      position,
      createdAt: new Date(),
    })),
    tradeWishes: wishes.map((label, position) => ({
      id: `wish-${position}`,
      listingId: pendingListing.id,
      label,
      position,
      createdAt: new Date(),
    })),
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    listingApi.count.mockResolvedValue(0);
    auditApi.create.mockResolvedValue({});
    listingApi.updateMany.mockResolvedValue({
      count: 1,
    });
  });

  it('reads only the requested listing audit with a bounded stable descending order', async () => {
    const decisions = [{ id: 'decision-1', listingId: 'listing-1' }];
    auditApi.findMany.mockResolvedValue(decisions);
    await expect(service.findModerationDecisions('listing-1')).resolves.toEqual(decisions);
    expect(auditApi.findMany).toHaveBeenCalledWith({
      where: { listingId: 'listing-1' },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: 50,
      select: {
        id: true, listingId: true, reportId: true, actorId: true,
        occurredAt: true, action: true, beforeState: true, afterState: true,
        reasonCode: true, reasonText: true, reviewedUpdatedAt: true,
      },
    });
    service.findModerationDecisions('listing-2', 100);
    expect(auditApi.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { listingId: 'listing-2' }, take: 100,
    }));
  });

  it.each([0, -1, 101, 2.5, Number.NaN])('rejects invalid audit limit %s before DB access', limit => {
    expect(() => service.findModerationDecisions('listing-1', limit)).toThrow(BadRequestException);
    expect(auditApi.findMany).not.toHaveBeenCalled();
  });

  it('creates a TRADE listing with normalized wishes as PENDING', async () => {
    listingApi.create.mockResolvedValue(richListing());

    const result = await service.create('owner-1', {
      title: pendingListing.title,
      description: pendingListing.description,
      operationType: ListingOperationType.TRADE,
      tradeWishes: wishes,
    });

    expect(result.tradeWishes).toHaveLength(5);
    expect(listingApi.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          ownerId: 'owner-1',
          status: ListingStatus.PENDING,
          tradeWishes: {
            create: wishes.map((label, position) => ({
              label,
              position,
            })),
          },
        }),
      }),
    );
  });

  it('rate-limits listing creation per authenticated owner', async () => {
    listingApi.count.mockResolvedValue(5);

    await expect(
      service.create('owner-1', {
        title: pendingListing.title,
        description: pendingListing.description,
        operationType: ListingOperationType.DONATION,
      }),
    ).rejects.toMatchObject({ status: 429 });

    expect(listingApi.count).toHaveBeenCalledWith({
      where: {
        ownerId: 'owner-1',
        status: ListingStatus.PENDING,
        createdAt: { gte: expect.any(Date) },
      },
    });
    expect(listingApi.create).not.toHaveBeenCalled();
  });

  it('rejects a TRADE listing with fewer than 5 distinct wishes', async () => {
    await expect(
      service.create('owner-1', {
        title: pendingListing.title,
        description: pendingListing.description,
        operationType: ListingOperationType.TRADE,
        tradeWishes: ['A', 'B', 'C', 'D'],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(listingApi.create).not.toHaveBeenCalled();
  });

  it('creates a DONATION without trade wishes', async () => {
    listingApi.create.mockResolvedValue(
      richListing({
        operationType: ListingOperationType.DONATION,
        tradeWishes: [],
      }),
    );

    await service.create('owner-1', {
      title: 'Objet à donner',
      description: 'Objet encore utile donné sans contrepartie.',
      operationType: ListingOperationType.DONATION,
    });

    expect(listingApi.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tradeWishes: {
            create: [],
          },
        }),
      }),
    );
  });

  it('exposes enriched APPROVED listings without storage keys', async () => {
    listingApi.findMany.mockResolvedValue([
      richListing({
        status: ListingStatus.APPROVED,
      }),
    ]);

    const result = await service.findPublic();

    expect(result).toHaveLength(1);
    expect(result[0]?.images).toHaveLength(5);
    expect(result[0]?.tradeWishes).toHaveLength(5);
    expect(result[0]?.images[0]).not.toHaveProperty('objectKey');
    expect(result[0]?.images[0]?.contentUrl).toContain(
      '/api/listings/listing-1/images/image-0/content',
    );
    expect(listingApi.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: ListingStatus.APPROVED,
          availabilityStatus: { in: [ListingAvailabilityStatus.AVAILABLE, ListingAvailabilityStatus.RESERVED] },
        },
      }),
    );
  });

  it('excludes completed DON/TROC from discovery, including filtered searches', async () => {
    listingApi.findMany.mockResolvedValue([
      richListing({ id: 'available', status: ListingStatus.APPROVED }),
      richListing({ id: 'reserved', status: ListingStatus.APPROVED,
        availabilityStatus: ListingAvailabilityStatus.RESERVED }),
    ]);

    const result = await service.findPublic({ q: 'romans', city: 'Rennes', category: 'Livres' });

    expect(result.map(item => item.id)).toEqual(['available', 'reserved']);
    expect(listingApi.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        status: ListingStatus.APPROVED,
        availabilityStatus: { in: [ListingAvailabilityStatus.AVAILABLE, ListingAvailabilityStatus.RESERVED] },
        city: { equals: 'Rennes', mode: 'insensitive' },
        category: { equals: 'Livres', mode: 'insensitive' },
        OR: expect.arrayContaining([
          { title: { contains: 'romans', mode: 'insensitive' } },
        ]),
      }),
    }));
  });

  it.each([ListingOperationType.DONATION, ListingOperationType.TRADE])(
    'preserves completed %s in owner history, direct links and existing favorites',
    async operationType => {
      const completed = richListing({
        status: ListingStatus.APPROVED,
        availabilityStatus: ListingAvailabilityStatus.COMPLETED,
        operationType,
      });
      listingApi.findFirst.mockResolvedValue(completed);
      listingApi.findMany.mockResolvedValue([completed]);

      await expect(service.findPublicById('listing-1')).resolves.toMatchObject({
        availabilityStatus: ListingAvailabilityStatus.COMPLETED,
      });
      await expect(service.findMine('owner-1')).resolves.toEqual([
        expect.objectContaining({ availabilityStatus: ListingAvailabilityStatus.COMPLETED }),
      ]);
      await expect(service.findPublicByIds(['listing-1'])).resolves.toEqual([
        expect.objectContaining({ availabilityStatus: ListingAvailabilityStatus.COMPLETED }),
      ]);
      expect(listingApi.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'listing-1', status: ListingStatus.APPROVED },
      }));
      expect(listingApi.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
        where: { id: { in: ['listing-1'] }, status: ListingStatus.APPROVED },
      }));
    },
  );

  it('returns one enriched APPROVED listing publicly by id', async () => {
    const approvedListing = richListing({
      status: ListingStatus.APPROVED,
    });
    listingApi.findFirst.mockResolvedValue(approvedListing);

    const result = await service.findPublicById('listing-1');

    expect(result.id).toBe('listing-1');
    expect(result.images).toHaveLength(5);
    expect(result.tradeWishes.map((wish) => wish.label)).toEqual(
      wishes,
    );
  });

  it('returns 404 for a listing that is not publicly approved', async () => {
    listingApi.findFirst.mockResolvedValue(null);

    await expect(
      service.findPublicById('listing-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns only the authenticated owner listings with assets', async () => {
    listingApi.findMany.mockResolvedValue([richListing()]);

    const result = await service.findMine('owner-1');

    expect(result).toHaveLength(1);
    expect(result[0]?.images).toHaveLength(5);
    expect(listingApi.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ownerId: 'owner-1' },
      }),
    );
  });

  it('returns PENDING listings by default for moderation', async () => {
    listingApi.findMany.mockResolvedValue([richListing()]);

    const result = await service.findForModeration();

    expect(result).toHaveLength(1);
    expect(result[0]?.tradeWishes).toHaveLength(5);
    expect(listingApi.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: ListingStatus.PENDING },
      }),
    );
  });

  it('rejects an empty owner update', async () => {
    await expect(
      service.updateOwned('listing-1', 'owner-1', {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks updates from another owner', async () => {
    listingApi.findUnique.mockResolvedValue(richListing());

    await expect(
      service.updateOwned('listing-1', 'other-owner', {
        title: 'Titre modifié',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('blocks modifications after approval', async () => {
    listingApi.findUnique.mockResolvedValue(
      richListing({
        status: ListingStatus.APPROVED,
      }),
    );

    await expect(
      service.updateOwned('listing-1', 'owner-1', {
        title: 'Titre modifié',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('updates wishes and returns the listing to PENDING', async () => {
    listingApi.findUnique.mockResolvedValue(richListing());
    listingApi.update.mockResolvedValue(
      richListing({
        title: 'Titre modifié',
      }),
    );

    const result = await service.updateOwned(
      'listing-1',
      'owner-1',
      {
        title: 'Titre modifié',
        tradeWishes: wishes,
      },
    );

    expect(result.title).toBe('Titre modifié');
    expect(listingApi.updateMany).toHaveBeenCalledWith({
      where: { id: 'listing-1', ownerId: 'owner-1', status: ListingStatus.PENDING, updatedAt: pendingListing.updatedAt },
      data: { updatedAt: expect.any(Date) },
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(listingApi.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'listing-1' },
        data: expect.objectContaining({
          title: 'Titre modifié',
          status: ListingStatus.PENDING,
          moderationReason: null,
          tradeWishes: {
            deleteMany: {},
            create: wishes.map((label, position) => ({
              label,
              position,
            })),
          },
        }),
      }),
    );
  });

  it('rejects a stale owner claim before changing fields or wishes', async () => {
    listingApi.findUnique.mockResolvedValue(richListing());
    listingApi.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.updateOwned('listing-1', 'owner-1', {
      title: 'Stale edit', tradeWishes: wishes,
    })).rejects.toBeInstanceOf(ConflictException);
    expect(listingApi.update).not.toHaveBeenCalled();
    expect(auditApi.create).not.toHaveBeenCalled();
  });

  it('propagates a nested edit failure inside the owner claim transaction', async () => {
    listingApi.findUnique.mockResolvedValue(richListing());
    listingApi.update.mockRejectedValueOnce(new Error('Nested wishes failed'));
    await expect(service.updateOwned('listing-1', 'owner-1', { tradeWishes: wishes }))
      .rejects.toThrow('Nested wishes failed');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(listingApi.updateMany).toHaveBeenCalledTimes(1);
  });

  it('clears trade wishes when switching to DONATION', async () => {
    listingApi.findUnique.mockResolvedValue(richListing());
    listingApi.update.mockResolvedValue(
      richListing({
        operationType: ListingOperationType.DONATION,
        tradeWishes: [],
      }),
    );

    await service.updateOwned('listing-1', 'owner-1', {
      operationType: ListingOperationType.DONATION,
    });

    expect(listingApi.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          operationType: ListingOperationType.DONATION,
          tradeWishes: {
            deleteMany: {},
            create: [],
          },
        }),
      }),
    );
  });

  it('resubmits a rejected listing as PENDING after owner edit', async () => {
    listingApi.findUnique.mockResolvedValue(
      richListing({
        status: ListingStatus.REJECTED,
        moderationReason: 'Description insuffisante',
      }),
    );
    listingApi.update.mockResolvedValue(richListing());

    await service.updateOwned('listing-1', 'owner-1', {
      description:
        'Description corrigée et suffisamment détaillée.',
    });

    expect(listingApi.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: ListingStatus.PENDING,
          moderationReason: null,
        }),
      }),
    );
  });

  it('returns 404 when the listing does not exist', async () => {
    listingApi.findUnique.mockResolvedValue(null);

    await expect(
      service.approve(
        'missing-listing',
        pendingListing.updatedAt.toISOString(),
        'moderator-1',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses approval when publication assets are incomplete', async () => {
    listingApi.findUnique.mockResolvedValue(
      richListing({
        images: [],
      }),
    );

    await expect(
      service.approve(
        'listing-1',
        pendingListing.updatedAt.toISOString(),
        'moderator-1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(listingApi.update).not.toHaveBeenCalled();
  });

  it('approves a PENDING listing only when enriched assets are valid', async () => {
    listingApi.findUnique
      .mockResolvedValueOnce(richListing())
      .mockResolvedValueOnce(
        richListing({
          status: ListingStatus.APPROVED,
        }),
      );

    const result = await service.approve(
      'listing-1',
      pendingListing.updatedAt.toISOString(),
      'moderator-1',
    );

    expect(result.status).toBe(ListingStatus.APPROVED);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(auditApi.create).toHaveBeenCalledWith({
      data: {
        listingId: 'listing-1', actorId: 'moderator-1', action: 'APPROVE',
        beforeState: 'PENDING', afterState: 'APPROVED',
        reasonCode: 'PUBLICATION_VALIDATED', reasonText: null,
        reviewedUpdatedAt: pendingListing.updatedAt,
      },
    });
    expect(result).not.toHaveProperty('actorId');
    expect(listingApi.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'listing-1',
        status: ListingStatus.PENDING,
        updatedAt: pendingListing.updatedAt,
      },
      data: {
        status: ListingStatus.APPROVED,
        moderationReason: null,
      },
    });
  });

  it('rejects approval when the reviewed revision is stale', async () => {
    listingApi.findUnique.mockResolvedValue(richListing());

    await expect(
      service.approve(
        'listing-1',
        new Date('2026-09-25T11:59:00Z').toISOString(),
        'moderator-1',
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(listingApi.updateMany).not.toHaveBeenCalled();
  });

  it('rejects approval when the listing changes after asset validation', async () => {
    listingApi.findUnique.mockResolvedValue(richListing());
    listingApi.updateMany.mockResolvedValue({
      count: 0,
    });

    await expect(
      service.approve(
        'listing-1',
        pendingListing.updatedAt.toISOString(),
        'moderator-1',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects moderation when the listing is no longer PENDING', async () => {
    listingApi.findUnique.mockResolvedValue(
      richListing({
        status: ListingStatus.APPROVED,
      }),
    );

    await expect(
      service.reject('listing-1', {
        reason: 'Tentative tardive',
        reviewedUpdatedAt: pendingListing.updatedAt.toISOString(),
      }, 'moderator-1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects a stale moderation revision before rejection', async () => {
    listingApi.findUnique.mockResolvedValue(richListing());

    await expect(
      service.reject('listing-1', {
        reason: 'Description insuffisante',
        reviewedUpdatedAt: new Date(
          '2026-09-25T11:59:00Z',
        ).toISOString(),
      }, 'moderator-1'),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(listingApi.updateMany).not.toHaveBeenCalled();
  });

  it('stores the moderation reason when rejecting the reviewed revision', async () => {
    listingApi.findUnique
      .mockResolvedValueOnce(richListing())
      .mockResolvedValueOnce(
        richListing({
          status: ListingStatus.REJECTED,
          moderationReason: 'Description insuffisante',
        }),
      );

    await service.reject('listing-1', {
      reason: 'Description insuffisante',
      reviewedUpdatedAt: pendingListing.updatedAt.toISOString(),
    }, 'moderator-1');

    expect(auditApi.create).toHaveBeenCalledWith({
      data: {
        listingId: 'listing-1', actorId: 'moderator-1', action: 'REJECT',
        beforeState: 'PENDING', afterState: 'REJECTED',
        reasonCode: 'MODERATOR_REJECTION', reasonText: 'Description insuffisante',
        reviewedUpdatedAt: pendingListing.updatedAt,
      },
    });

    expect(listingApi.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'listing-1',
        status: ListingStatus.PENDING,
        updatedAt: pendingListing.updatedAt,
      },
      data: {
        status: ListingStatus.REJECTED,
        moderationReason: 'Description insuffisante',
      },
    });
  });
  it.each(['   ', 'x'.repeat(501)])('rejects invalid trimmed reason lengths before a database claim', async (reason) => {
    await expect(service.reject('listing-1', {
      reason, reviewedUpdatedAt: pendingListing.updatedAt.toISOString(),
    }, 'moderator-1')).rejects.toBeInstanceOf(BadRequestException);
    expect(listingApi.updateMany).not.toHaveBeenCalled();
    expect(auditApi.create).not.toHaveBeenCalled();
  });

  it('does not append a decision when the conditional claim loses', async () => {
    listingApi.findUnique.mockResolvedValue(richListing());
    listingApi.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.reject('listing-1', {
      reason: 'Description insuffisante', reviewedUpdatedAt: pendingListing.updatedAt.toISOString(),
    }, 'moderator-1')).rejects.toBeInstanceOf(ConflictException);
    expect(auditApi.create).not.toHaveBeenCalled();
  });

  it('propagates a failed audit insert and never returns a successful decision', async () => {
    listingApi.findUnique.mockResolvedValue(richListing());
    auditApi.create.mockRejectedValueOnce(new Error('Audit unavailable'));
    await expect(service.approve('listing-1', pendingListing.updatedAt.toISOString(), 'moderator-1'))
      .rejects.toThrow('Audit unavailable');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(listingApi.findUnique).toHaveBeenCalledTimes(1);
  });

  it('fails the transaction when the post-claim listing read is missing', async () => {
    listingApi.findUnique.mockResolvedValueOnce(richListing()).mockResolvedValueOnce(null);
    await expect(service.approve('listing-1', pendingListing.updatedAt.toISOString(), 'moderator-1'))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(auditApi.create).toHaveBeenCalledTimes(1);
  });

});
