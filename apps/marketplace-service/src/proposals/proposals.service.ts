import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ProposalStatus, ProposalType } from '../../generated/prisma';
import { randomUUID } from 'node:crypto';
import { CatalogClientService } from '../catalog/catalog-client.service';
import { MARKETPLACE_EVENT_TYPES } from '../events/event-contract';
import { MarketplaceRulesService } from '../marketplace/marketplace-rules.service';
import { PrismaService } from '../prisma/prisma.service';

export type CreateProposalInput = {
  targetListingId?: string;
  type?: string;
  offeredListingId?: string;
  message?: string;
};

@Injectable()
export class ProposalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogClientService,
    private readonly rules: MarketplaceRulesService,
  ) {}

  async create(requesterId: string, input: CreateProposalInput) {
    await this.assertWithinCreationRateLimit(requesterId);

    const targetListingId = this.requiredId(
      input.targetListingId,
      'targetListingId',
    );
    const type = this.proposalType(input.type);
    const message = this.message(input.message);
    const target = await this.catalog.getListing(targetListingId);

    let offeredListingId: string | null = null;

    if (type === ProposalType.DONATION_REQUEST) {
      if (input.offeredListingId?.trim()) {
        throw new BadRequestException(
          'A donation request cannot include an offered listing',
        );
      }

      this.rules.assertCanRequestDonation(target, requesterId);
    } else {
      offeredListingId = this.requiredId(
        input.offeredListingId,
        'offeredListingId',
      );
      const offered = await this.catalog.getListing(offeredListingId);
      this.rules.assertCanOfferTrade(target, offered, requesterId);
    }

    return this.prisma.$transaction(async (tx) => {
      const proposal = await tx.proposal.create({
        data: {
          targetListingId,
          requesterId,
          type,
          offeredListingId,
          message,
        },
      });

      await tx.conversation.create({
        data: {
          proposalId: proposal.id,
          ownerId: target.ownerId,
          requesterId,
          messages: message
            ? {
                create: {
                  senderId: requesterId,
                  body: message,
                },
              }
            : undefined,
        },
      });

      await tx.marketplaceOutboxEvent.create({
        data: {
          eventId: randomUUID(),
          type: MARKETPLACE_EVENT_TYPES.PROPOSAL_CREATED,
          payload: {
            proposalId: proposal.id,
            targetListingId,
            requesterId,
            ownerId: target.ownerId,
            proposalType: type,
            offeredListingId,
          },
          occurredAt: new Date(),
        },
      });

      return proposal;
    });
  }

  findMine(requesterId: string) {
    return this.prisma.proposal.findMany({
      where: { requesterId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findReceived(ownerId: string) {
    const ownedListingIds = await this.catalog.getOwnerListingIds(ownerId);
    if (ownedListingIds.length === 0) {
      return [];
    }

    // Catalog alone owns listing records; Marketplace joins only by IDs.
    return this.prisma.proposal.findMany({
      where: { targetListingId: { in: ownedListingIds } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async reject(id: string, ownerId: string) {
    const proposal = await this.prisma.proposal.findUnique({
      where: { id },
    });

    if (!proposal) {
      throw new NotFoundException('Proposal not found');
    }

    const target = await this.catalog.getListing(proposal.targetListingId);
    if (target.ownerId !== ownerId) {
      throw new ForbiddenException(
        'Only the target listing owner can reject this proposal',
      );
    }

    // The rejection and its event must COMMIT together. A transient
    // RabbitMQ outage cannot silently lose proposal.rejected: the outbox
    // worker will publish the persisted envelope after recovery.
    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.proposal.updateMany({
        where: { id: proposal.id, status: ProposalStatus.PENDING },
        data: {
          status: ProposalStatus.REJECTED,
          resolvedAt: new Date(),
        },
      });
      if (claim.count !== 1) {
        throw new ConflictException('Only a pending proposal can be rejected');
      }

      await tx.marketplaceOutboxEvent.create({
        data: {
          eventId: randomUUID(),
          type: MARKETPLACE_EVENT_TYPES.PROPOSAL_REJECTED,
          payload: {
            proposalId: proposal.id,
            targetListingId: proposal.targetListingId,
            requesterId: proposal.requesterId,
            ownerId,
          },
          occurredAt: new Date(),
        },
      });

      return tx.proposal.findUniqueOrThrow({ where: { id } });
    });
  }

  async accept(id: string, ownerId: string) {
    const proposal = await this.prisma.proposal.findUnique({
      where: { id },
    });

    if (!proposal) {
      throw new NotFoundException('Proposal not found');
    }

    const target = await this.catalog.getListing(proposal.targetListingId);

    if (target.ownerId !== ownerId) {
      throw new ForbiddenException(
        'Only the target listing owner can accept this proposal',
      );
    }

    const offered = proposal.offeredListingId
      ? await this.catalog.getListing(proposal.offeredListingId)
      : undefined;

    this.rules.assertProposalCanBeAccepted(
      target,
      proposal.status,
      offered,
    );

    let targetReserved = false;
    let offeredReserved = false;

    try {
      await this.catalog.reserveListing(target.id);
      targetReserved = true;

      if (offered) {
        await this.catalog.reserveListing(offered.id);
        offeredReserved = true;
      }

      return await this.prisma.$transaction(async (tx) => {
        const accepted = await tx.proposal.updateMany({
          where: {
            id: proposal.id,
            status: ProposalStatus.PENDING,
          },
          data: {
            status: ProposalStatus.ACCEPTED,
            resolvedAt: new Date(),
          },
        });

        if (accepted.count !== 1) {
          throw new ConflictException(
            'Only a pending proposal can be accepted',
          );
        }

        // Return exactly the proposals transitioned by this statement.
        // Publishing outside the transaction could silently lose automatic
        // rejections when RabbitMQ is unavailable.
        const automaticallyRejected = await tx.proposal.updateManyAndReturn({
          where: {
            id: { not: proposal.id },
            targetListingId: proposal.targetListingId,
            status: ProposalStatus.PENDING,
          },
          data: {
            status: ProposalStatus.REJECTED,
            resolvedAt: new Date(),
          },
          select: {
            id: true,
            targetListingId: true,
            requesterId: true,
          },
        });

        if (automaticallyRejected.length > 0) {
          await tx.marketplaceOutboxEvent.createMany({
            data: automaticallyRejected.map((rejected) => ({
              eventId: randomUUID(),
              type: MARKETPLACE_EVENT_TYPES.PROPOSAL_REJECTED,
              payload: {
                proposalId: rejected.id,
                targetListingId: rejected.targetListingId,
                requesterId: rejected.requesterId,
                ownerId,
              },
              occurredAt: new Date(),
            })),
          });
        }

        const transaction = await tx.marketplaceTransaction.create({
          data: {
            proposalId: proposal.id,
            targetListingId: proposal.targetListingId,
            offeredListingId: proposal.offeredListingId,
            ownerId,
            requesterId: proposal.requesterId,
          },
        });
        await tx.marketplaceOutboxEvent.create({
          data: {
            eventId: randomUUID(),
            type: MARKETPLACE_EVENT_TYPES.PROPOSAL_ACCEPTED,
            payload: {
              proposalId: proposal.id,
              transactionId: transaction.id,
              targetListingId: proposal.targetListingId,
              offeredListingId: proposal.offeredListingId,
              ownerId,
              requesterId: proposal.requesterId,
            },
            occurredAt: new Date(),
          },
        });

        return transaction;
      });
    } catch (error) {
      if (offeredReserved && offered) {
        await this.safeRelease(offered.id);
      }

      if (targetReserved) {
        await this.safeRelease(target.id);
      }

      throw error;
    }
  }

  private async assertWithinCreationRateLimit(
    requesterId: string,
  ): Promise<void> {
    const windowMs = 5 * 60 * 1000;
    const maxProposals = 10;
    const createdSince = new Date(Date.now() - windowMs);

    const recentCount = await this.prisma.proposal.count({
      where: {
        requesterId,
        createdAt: { gte: createdSince },
      },
    });

    if (recentCount >= maxProposals) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message:
            'Trop de propositions envoyées. Réessayez dans quelques minutes.',
          retryAfterSeconds: Math.ceil(windowMs / 1000),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async safeRelease(id: string): Promise<void> {
    try {
      await this.catalog.releaseListing(id);
    } catch {
      // Best-effort compensation. A later reconciliation job can retry it.
    }
  }

  private requiredId(value: string | undefined, field: string): string {
    const normalized = value?.trim();

    if (!normalized) {
      throw new BadRequestException(`${field} is required`);
    }

    return normalized;
  }

  private proposalType(value: string | undefined): ProposalType {
    if (
      value !== ProposalType.DONATION_REQUEST &&
      value !== ProposalType.TRADE_OFFER
    ) {
      throw new BadRequestException('Invalid proposal type');
    }

    return value;
  }

  private message(value: string | undefined): string | null {
    if (value === undefined) {
      return null;
    }

    if (typeof value !== 'string') {
      throw new BadRequestException('message must be a string');
    }

    const normalized = value.trim();

    if (normalized.length > 1000) {
      throw new BadRequestException('message must be at most 1000 characters');
    }

    return normalized || null;
  }
}
