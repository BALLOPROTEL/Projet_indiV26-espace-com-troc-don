import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Listing,
  ListingImage,
  ListingAvailabilityStatus,
  ListingOperationType,
  ListingStatus,
  ListingTradeWish,
  ModerationDecisionAction,
} from '../../generated/prisma';
import { MarketplaceRulesService } from '../marketplace/marketplace-rules.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateListingDto } from './dto/create-listing.dto';
import { RejectListingDto } from './dto/reject-listing.dto';
import { ListingSearchDto } from './dto/listing-search.dto';
import { UpdateListingDto } from './dto/update-listing.dto';

type ListingWithAssets = Listing & {
  images: ListingImage[];
  tradeWishes: ListingTradeWish[];
};

export type ListingImageView = {
  id: string;
  position: number;
  mimeType: string;
  sizeBytes: number;
  contentUrl: string;
};

export type ListingTradeWishView = {
  id: string;
  label: string;
  position: number;
};

export type ListingView = Listing & {
  images: ListingImageView[];
  tradeWishes: ListingTradeWishView[];
};

const assetInclude = {
  images: {
    orderBy: {
      position: 'asc' as const,
    },
  },
  tradeWishes: {
    orderBy: {
      position: 'asc' as const,
    },
  },
};

@Injectable()
export class ListingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly marketplaceRules: MarketplaceRulesService,
  ) {}

  async create(
    ownerId: string,
    input: CreateListingDto,
  ): Promise<ListingView> {
    await this.assertWithinCreationRateLimit(ownerId);

    const tradeWishes = this.marketplaceRules.validateTradeWishes(
      input.operationType,
      input.tradeWishes ?? [],
    );

    const listing = await this.prisma.listing.create({
      data: {
        ownerId,
        title: input.title,
        description: input.description,
        operationType: input.operationType,
        category: input.category?.trim() || null,
        city: input.city?.trim() || null,
        condition: input.condition ?? null,
        status: ListingStatus.PENDING,
        tradeWishes: {
          create: tradeWishes.map((label, position) => ({
            label,
            position,
          })),
        },
      },
      include: assetInclude,
    });

    return this.toView(listing);
  }

  /** ADMIN-only grouped aggregate. No identities, content or private URLs. */
  async adminCatalogSummary() {
    const rows = await this.prisma.listing.groupBy({
      by: ['status', 'operationType', 'availabilityStatus'],
      _count: { _all: true },
    });
    const result = {
      total: 0,
      byStatus: { pending: 0, approved: 0, rejected: 0 },
      byOperation: { donations: 0, trades: 0 },
      approvedAvailability: { available: 0, reserved: 0, completed: 0 },
    };

    for (const row of rows) {
      const count = row._count._all;
      result.total += count;
      if (row.status === ListingStatus.PENDING) result.byStatus.pending += count;
      if (row.status === ListingStatus.APPROVED) result.byStatus.approved += count;
      if (row.status === ListingStatus.REJECTED) result.byStatus.rejected += count;

      if (row.operationType === ListingOperationType.DONATION) {
        result.byOperation.donations += count;
      } else {
        result.byOperation.trades += count;
      }

      if (row.status === ListingStatus.APPROVED) {
        if (row.availabilityStatus === 'AVAILABLE') result.approvedAvailability.available += count;
        if (row.availabilityStatus === 'RESERVED') result.approvedAvailability.reserved += count;
        if (row.availabilityStatus === 'COMPLETED') result.approvedAvailability.completed += count;
      }
    }

    return result;
  }

  async findPublic(
    query: ListingSearchDto = {},
  ): Promise<ListingView[]> {
    const q = query.q?.trim();
    const category = query.category?.trim();
    const city = query.city?.trim();

    const listings = await this.prisma.listing.findMany({
      where: {
        status: ListingStatus.APPROVED,
        // Completed listings remain addressable for history, but are no longer discoverable.
        availabilityStatus: { in: [ListingAvailabilityStatus.AVAILABLE, ListingAvailabilityStatus.RESERVED] },
        ...(query.condition ? { condition: query.condition } : {}),
        ...(category
          ? {
              category: {
                equals: category,
                mode: 'insensitive' as const,
              },
            }
          : {}),
        ...(city
          ? {
              city: {
                equals: city,
                mode: 'insensitive' as const,
              },
            }
          : {}),
        ...(q
          ? {
              OR: [
                {
                  title: {
                    contains: q,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  description: {
                    contains: q,
                    mode: 'insensitive' as const,
                  },
                },
              ],
            }
          : {}),
      },
      include: assetInclude,
      orderBy: {
        createdAt: 'desc',
      },
    });

    return listings.map((listing) => this.toView(listing));
  }

  async findPublicById(id: string): Promise<ListingView> {
    const listing = await this.prisma.listing.findFirst({
      where: {
        id,
        status: ListingStatus.APPROVED,
      },
      include: assetInclude,
    });

    if (!listing) {
      throw new NotFoundException('Listing not found');
    }

    return this.toView(listing);
  }

  async findPublicByIds(ids: string[]): Promise<ListingView[]> {
    if (ids.length === 0) {
      return [];
    }

    const uniqueIds = [...new Set(ids)];
    const listings = await this.prisma.listing.findMany({
      where: {
        id: { in: uniqueIds },
        status: ListingStatus.APPROVED,
      },
      include: assetInclude,
    });
    const byId = new Map(
      listings.map((listing) => [listing.id, listing]),
    );

    return ids.flatMap((id) => {
      const listing = byId.get(id);
      return listing ? [this.toView(listing)] : [];
    });
  }

  async findMine(ownerId: string): Promise<ListingView[]> {
    const listings = await this.prisma.listing.findMany({
      where: {
        ownerId,
      },
      include: assetInclude,
      orderBy: {
        createdAt: 'desc',
      },
    });

    return listings.map((listing) => this.toView(listing));
  }

  async updateOwned(
    id: string,
    ownerId: string,
    input: UpdateListingDto,
  ): Promise<ListingView> {
    if (
      input.title === undefined &&
      input.description === undefined &&
      input.operationType === undefined &&
      input.category === undefined &&
      input.city === undefined &&
      input.condition === undefined &&
      input.tradeWishes === undefined
    ) {
      throw new BadRequestException(
        'At least one editable field is required',
      );
    }

    const listing = await this.requireListing(id);

    if (listing.ownerId !== ownerId) {
      throw new ForbiddenException(
        'Only the listing owner may edit it',
      );
    }

    if (listing.status === ListingStatus.APPROVED) {
      throw new ConflictException(
        'An approved listing cannot be edited',
      );
    }

    const operationType =
      input.operationType ?? listing.operationType;
    const shouldReplaceWishes =
      input.tradeWishes !== undefined ||
      input.operationType !== undefined;
    const currentWishes = listing.tradeWishes.map(
      (wish) => wish.label,
    );
    const wishesForValidation =
      input.tradeWishes ??
      (operationType === ListingOperationType.DONATION
        ? []
        : currentWishes);
    const normalizedWishes = shouldReplaceWishes
      ? this.marketplaceRules.validateTradeWishes(
          operationType,
          wishesForValidation,
        )
      : currentWishes;

    const nextRevision = new Date(Math.max(Date.now(), listing.updatedAt.getTime() + 1));
    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.listing.updateMany({
        where: { id, ownerId, status: listing.status, updatedAt: listing.updatedAt },
        data: { updatedAt: nextRevision },
      });
      if (claim.count !== 1) {
        throw new ConflictException('Listing changed while it was being edited; reload and retry');
      }

      const updated = await tx.listing.update({
        where: { id },
        data: {
          title: input.title,
          description: input.description,
          operationType: input.operationType,
          category:
            input.category === undefined
              ? undefined
              : input.category.trim() || null,
          city:
            input.city === undefined
              ? undefined
              : input.city.trim() || null,
          condition: input.condition,
          status: ListingStatus.PENDING,
          moderationReason: null,
          updatedAt: nextRevision,
          tradeWishes: shouldReplaceWishes
            ? {
                deleteMany: {},
                create: normalizedWishes.map(
                  (label, position) => ({
                    label,
                    position,
                  }),
                ),
              }
            : undefined,
        },
        include: assetInclude,
      });

      return this.toView(updated);
    });
  }

  findModerationDecisions(listingId: string, limit = 50) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Audit limit must be an integer between 1 and 100');
    }
    return this.prisma.moderationDecision.findMany({
      where: { listingId },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: {
        id: true,
        listingId: true,
        reportId: true,
        actorId: true,
        occurredAt: true,
        action: true,
        beforeState: true,
        afterState: true,
        reasonCode: true,
        reasonText: true,
        reviewedUpdatedAt: true,
      },
    });
  }

  async findForModeration(
    status: ListingStatus = ListingStatus.PENDING,
  ): Promise<ListingView[]> {
    const listings = await this.prisma.listing.findMany({
      where: {
        status,
      },
      include: assetInclude,
      orderBy: {
        createdAt: 'asc',
      },
    });

    return listings.map((listing) => this.toView(listing));
  }

  async approve(
    id: string,
    reviewedUpdatedAt: string,
    actorId: string,
  ): Promise<ListingView> {
    const listing = await this.requirePendingListing(id);

    if (listing.updatedAt.toISOString() !== reviewedUpdatedAt) {
      throw new ConflictException(
        'Listing changed after moderator review; reload before approval',
      );
    }

    this.marketplaceRules.validatePublicationAssets(
      listing.operationType,
      listing.images.length,
      listing.tradeWishes.map((wish) => wish.label),
    );

    return this.applyModeration(listing, actorId, ModerationDecisionAction.APPROVE, null);
  }

  async reject(
    id: string,
    input: RejectListingDto,
    actorId: string,
  ): Promise<ListingView> {
    const reason = input.reason.trim();
    if (reason.length < 3 || reason.length > 500) {
      throw new BadRequestException('Moderation reason must contain 3 to 500 characters');
    }
    const listing = await this.requirePendingListing(id);

    if (
      listing.updatedAt.toISOString() !== input.reviewedUpdatedAt
    ) {
      throw new ConflictException(
        'Listing changed after moderator review; reload before rejection',
      );
    }

    return this.applyModeration(listing, actorId, ModerationDecisionAction.REJECT, reason);
  }

  private applyModeration(
    listing: ListingWithAssets,
    actorId: string,
    action: ModerationDecisionAction,
    reason: string | null,
  ): Promise<ListingView> {
    const approval = action === ModerationDecisionAction.APPROVE;
    const status = approval ? ListingStatus.APPROVED : ListingStatus.REJECTED;
    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.listing.updateMany({
        where: {
          id: listing.id,
          status: ListingStatus.PENDING,
          updatedAt: listing.updatedAt,
        },
        data: { status, moderationReason: reason },
      });

      if (claim.count !== 1) {
        throw new ConflictException(
          approval
            ? 'Listing changed while approval was being processed; retry'
            : 'Listing changed while rejection was being processed; retry',
        );
      }

      await tx.moderationDecision.create({
        data: {
          listingId: listing.id,
          actorId,
          action,
          beforeState: ListingStatus.PENDING,
          afterState: status,
          reasonCode: approval ? 'PUBLICATION_VALIDATED' : 'MODERATOR_REJECTION',
          reasonText: reason,
          reviewedUpdatedAt: listing.updatedAt,
        },
      });

      const current = await tx.listing.findUnique({
        where: { id: listing.id }, include: assetInclude,
      });
      if (!current) throw new NotFoundException('Listing not found');
      return this.toView(current);
    });
  }

  private async assertWithinCreationRateLimit(
    ownerId: string,
  ): Promise<void> {
    const windowMs = 10 * 60 * 1000;
    const maxListings = 5;
    const createdSince = new Date(Date.now() - windowMs);

    const recentCount = await this.prisma.listing.count({
      where: {
        ownerId,
        status: ListingStatus.PENDING,
        createdAt: { gte: createdSince },
      },
    });

    if (recentCount >= maxListings) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message:
            'Trop d’annonces sont déjà en attente de modération. Réessayez après traitement de vos annonces.',
          retryAfterSeconds: Math.ceil(windowMs / 1000),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async requireListing(
    id: string,
  ): Promise<ListingWithAssets> {
    const listing = await this.prisma.listing.findUnique({
      where: { id },
      include: assetInclude,
    });

    if (!listing) {
      throw new NotFoundException('Listing not found');
    }

    return listing;
  }

  private async requirePendingListing(
    id: string,
  ): Promise<ListingWithAssets> {
    const listing = await this.requireListing(id);

    if (listing.status !== ListingStatus.PENDING) {
      throw new ConflictException(
        'Only a pending listing can be moderated',
      );
    }

    return listing;
  }

  private toView(listing: ListingWithAssets): ListingView {
    return {
      id: listing.id,
      ownerId: listing.ownerId,
      title: listing.title,
      description: listing.description,
      operationType: listing.operationType,
      status: listing.status,
      availabilityStatus: listing.availabilityStatus,
      moderationReason: listing.moderationReason,
      category: listing.category,
      city: listing.city,
      condition: listing.condition,
      createdAt: listing.createdAt,
      updatedAt: listing.updatedAt,
      images: listing.images.map((image) => ({
        id: image.id,
        position: image.position,
        mimeType: image.mimeType,
        sizeBytes: image.sizeBytes,
        contentUrl:
          `/api/listings/${listing.id}/images/${image.id}/content`,
      })),
      tradeWishes: listing.tradeWishes.map((wish) => ({
        id: wish.id,
        label: wish.label,
        position: wish.position,
      })),
    };
  }
}
