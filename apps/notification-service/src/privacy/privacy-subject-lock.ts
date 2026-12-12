import { createHash } from 'node:crypto';
import { Prisma } from '../../generated/prisma';

// A stable pseudonymous key, not an anonymous identifier. A separate retention
// decision is required before real deployment. Never persist the raw subject.
export function privacySubjectKey(subject: string): string {
  return createHash('sha256').update('notification-privacy:v1:' + subject).digest('hex');
}

export async function lockPrivacySubjects(
  tx: Prisma.TransactionClient,
  subjects: string[],
): Promise<string[]> {
  const keys = [...new Set(subjects.map(privacySubjectKey))].sort((left, right) => left.localeCompare(right));
  // Identical lock order for all events prevents a reversed actor pair from
  // deadlocking. Locks release automatically on transaction commit/rollback.
  for (const key of keys) {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key}::text, 0::bigint))`;
  }
  return keys;
}
