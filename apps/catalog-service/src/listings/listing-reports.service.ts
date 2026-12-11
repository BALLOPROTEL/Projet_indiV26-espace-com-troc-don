import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ListingAvailabilityStatus,
  ListingReportStatus,
  ListingStatus,
  ModerationDecisionAction,
} from '../../generated/prisma';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateListingReportDto,
  ReviewListingReportDto,
} from './dto/listing-report.dto';

@Injectable()
export class ListingReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    reporterId: string,
    listingId: string,
    input: CreateListingReportDto,
  ) {
    const listing = await this.prisma.listing.findFirst({
      where: {
        id: listingId,
        status: ListingStatus.APPROVED,
      },
      select: {
        id: true,
        ownerId: true,
      },
    });

    if (!listing) {
      throw new NotFoundException('Listing not found');
    }

    if (listing.ownerId === reporterId) {
      throw new ForbiddenException(
        'You cannot report your own listing',
      );
    }

    const duplicate = await this.prisma.listingReport.findUnique({
      where: {
        listingId_reporterId: {
          listingId,
          reporterId,
        },
      },
      select: { id: true },
    });

    if (duplicate) {
      throw new ConflictException(
        'You already reported this listing',
      );
    }

    const since = new Date(Date.now() - 60 * 60_000);
    const recent = await this.prisma.listingReport.count({
      where: {
        reporterId,
        createdAt: { gte: since },
      },
    });

    if (recent >= 10) {
      throw new HttpException(
        'Trop de signalements envoyés. Réessayez plus tard.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return this.prisma.listingReport.create({
      data: {
        listingId,
        reporterId,
        reason: input.reason,
        details: input.details?.trim() || null,
      },
      select: {
        id: true,
        listingId: true,
        reason: true,
        status: true,
        createdAt: true,
      },
    });
  }

  findForModeration(
    status: ListingReportStatus = ListingReportStatus.OPEN,
  ) {
    return this.prisma.listingReport.findMany({
      where: { status },
      include: {
        listing: {
          select: {
            id: true,
            ownerId: true,
            title: true,
            description: true,
            status: true,
            availabilityStatus: true,
            category: true,
            city: true,
            condition: true,
            createdAt: true,
          },
        },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 500,
    });
  }

  async review(
    id: string,
    reviewerId: string,
    input: ReviewListingReportDto,
  ) {
    const report = await this.prisma.listingReport.findUnique({
      where: { id },
      include: {
        listing: {
          select: {
            id: true,
            title: true,
            status: true,
            availabilityStatus: true,
            updatedAt: true,
          },
        },
      },
    });

    if (!report) {
      throw new NotFoundException('Listing report not found');
    }

    const include = { listing: { select: { id: true, title: true, status: true } } } as const;
    // A replay of an already recorded state is a read, not another decision.
    if (report.status === input.status) {
      const current = await this.prisma.listingReport.findUnique({
        where: { id },
        include,
      });
      if (!current || current.status !== input.status) {
        throw new ConflictException('Report changed; reload and retry');
      }
      return current;
    }

    const actions = {
      [ListingReportStatus.REVIEWED]: ModerationDecisionAction.REPORT_REVIEWED,
      [ListingReportStatus.DISMISSED]: ModerationDecisionAction.REPORT_DISMISSED,
      [ListingReportStatus.ACTIONED]: ModerationDecisionAction.REPORT_ACTIONED,
    } as const;
    if (input.status === ListingReportStatus.OPEN) {
      throw new ConflictException('A moderation decision cannot reopen a report');
    }
    const now = new Date();
    const nextRevision = new Date(Math.max(now.getTime(), report.updatedAt.getTime() + 1));

    return this.prisma.$transaction(async (tx) => {
      if (input.status === ListingReportStatus.ACTIONED) {
        if (report.listing.availabilityStatus !== ListingAvailabilityStatus.AVAILABLE) {
          throw new ConflictException(
            'A reserved or completed listing cannot be removed through report moderation',
          );
        }
        const listing = report.listing;
        const withdraw = listing.status === ListingStatus.APPROVED;
        // Lock the exact listing revision and availability before deciding.
        // On a previously nonpublic listing preserve the old no-removal behavior.
        const claim = await tx.listing.updateMany({
          where: {
            id: report.listingId,
            status: listing.status,
            availabilityStatus: ListingAvailabilityStatus.AVAILABLE,
            updatedAt: listing.updatedAt,
          },
          data: withdraw
            ? {
                status: ListingStatus.REJECTED,
                moderationReason: 'Retirée après signalement: ' + report.reason,
                updatedAt: new Date(Math.max(now.getTime(), listing.updatedAt.getTime() + 1)),
              }
            : { updatedAt: listing.updatedAt },
        });
        if (claim.count !== 1) {
          throw new ConflictException('Listing changed during report moderation; reload and retry');
        }
      }

      const claim = await tx.listingReport.updateMany({
        where: { id, status: report.status, updatedAt: report.updatedAt },
        data: { status: input.status, reviewerId, reviewedAt: now, updatedAt: nextRevision },
      });
      if (claim.count !== 1) {
        throw new ConflictException('Report changed; reload and retry');
      }
      await tx.moderationDecision.create({
        data: {
          listingId: report.listingId,
          reportId: id,
          actorId: reviewerId,
          action: actions[input.status],
          beforeState: report.status,
          afterState: input.status,
          reasonCode: report.reason,
          reviewedUpdatedAt: report.updatedAt,
        },
      });
      return tx.listingReport.findUniqueOrThrow({ where: { id }, include });
    });
  }
}
