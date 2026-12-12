import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma';
import { lockPrivacySubjects } from './privacy-subject-lock';
import { NotificationPrismaService } from '../prisma/prisma.service';

@Injectable()
export class PrivacyService {
  constructor(private readonly prisma: NotificationPrismaService) {}

  async anonymize(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const [subjectKey] = await lockPrivacySubjects(tx, [userId]);
      // Read DB time after acquiring the lock; monotonic across retries.
      await tx.$executeRaw`
        INSERT INTO "notification_privacy_cutoffs" ("subjectKey", "cutoff")
        VALUES (${subjectKey}, clock_timestamp())
        ON CONFLICT ("subjectKey") DO UPDATE SET "cutoff" =
          GREATEST("notification_privacy_cutoffs"."cutoff", EXCLUDED."cutoff")
      `;
      const removed = await tx.$executeRaw`
        DELETE FROM "notification_events"
        WHERE ${userId} = ANY("recipientIds")
        OR strpos(CAST("event" AS TEXT), ${userId}) > 0
      `;
      return { eventsRemoved: removed };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }
}
