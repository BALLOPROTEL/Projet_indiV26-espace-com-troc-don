import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { MarketplaceTransactionStatus } from '../../generated/prisma';
import { CatalogClientService } from '../catalog/catalog-client.service';
import { MARKETPLACE_EVENT_TYPES } from '../events/event-contract';
import { MarketplaceRulesService } from '../marketplace/marketplace-rules.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogClientService,
    private readonly rules: MarketplaceRulesService,
  ) {}

  findMine(actorId: string) {
    return this.prisma.marketplaceTransaction.findMany({
      where: {
        OR: [{ ownerId: actorId }, { requesterId: actorId }],
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async confirm(id: string, actorId: string) {
    let transaction = await this.prisma.marketplaceTransaction.findUnique({
      where: { id },
    });

    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    this.rules.assertCanConfirmTransaction(transaction, actorId);

    const now = new Date();

    if (actorId === transaction.ownerId && !transaction.ownerConfirmedAt) {
      await this.prisma.marketplaceTransaction.update({
        where: { id },
        data: { ownerConfirmedAt: now },
      });
    }

    if (
      actorId === transaction.requesterId &&
      !transaction.requesterConfirmedAt
    ) {
      await this.prisma.marketplaceTransaction.update({
        where: { id },
        data: { requesterConfirmedAt: now },
      });
    }

    transaction = await this.prisma.marketplaceTransaction.findUnique({
      where: { id },
    });

    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    if (
      transaction.status === MarketplaceTransactionStatus.IN_PROGRESS &&
      transaction.ownerConfirmedAt &&
      transaction.requesterConfirmedAt
    ) {
      await this.catalog.completeListing(transaction.targetListingId);

      if (transaction.offeredListingId) {
        await this.catalog.completeListing(transaction.offeredListingId);
      }

      const confirmed = transaction;
      transaction = await this.prisma.$transaction(async (tx) => {
        const completedAt = new Date();
        const completionClaim = await tx.marketplaceTransaction.updateMany({
          where: {
            id,
            status: MarketplaceTransactionStatus.IN_PROGRESS,
            ownerConfirmedAt: { not: null },
            requesterConfirmedAt: { not: null },
          },
          data: {
            status: MarketplaceTransactionStatus.COMPLETED,
            completedAt,
          },
        });

        if (completionClaim.count === 1) {
          await tx.marketplaceOutboxEvent.create({
            data: {
              eventId: randomUUID(),
              type: MARKETPLACE_EVENT_TYPES.TRANSACTION_COMPLETED,
              payload: {
                transactionId: confirmed.id,
                proposalId: confirmed.proposalId,
                targetListingId: confirmed.targetListingId,
                offeredListingId: confirmed.offeredListingId,
                ownerId: confirmed.ownerId,
                requesterId: confirmed.requesterId,
              },
              occurredAt: completedAt,
            },
          });
        }

        const current = await tx.marketplaceTransaction.findUnique({
          where: { id },
        });
        if (!current) {
          throw new NotFoundException('Transaction not found');
        }
        return current;
      });
    }

    return transaction;
  }
}
