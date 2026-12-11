import type { Prisma } from '../../generated/prisma';

// Retain the decision code and states while removing the affected identity
// and free text for decisions by the actor or on their withdrawn listings.
export async function redactModerationDecisions(
  tx: Pick<Prisma.TransactionClient, 'moderationDecision'>,
  userId: string,
  replacementId: string,
  listingIds: string[],
): Promise<void> {
  await tx.moderationDecision.updateMany({
    where: { OR: [{ actorId: userId }, { listingId: { in: listingIds } }] },
    data: { reasonText: null },
  });
  await tx.moderationDecision.updateMany({
    where: { actorId: userId },
    data: { actorId: replacementId },
  });
}
