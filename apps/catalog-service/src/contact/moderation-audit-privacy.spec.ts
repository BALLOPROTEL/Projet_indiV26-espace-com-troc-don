import type { Prisma } from '../../generated/prisma';
import { redactModerationDecisions } from './moderation-audit-privacy';

describe('redactModerationDecisions', () => {
  it.each([{ ids: [] as string[] }, { ids: ['listing-1', 'listing-2'] }])('redacts affected reasons and replaces only the actor identity ($ids)', async ({ ids }) => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = { moderationDecision: { updateMany } } as unknown as Pick<Prisma.TransactionClient, 'moderationDecision'>;
    await redactModerationDecisions(tx, 'user-1', 'anon-1', ids);
    expect(updateMany).toHaveBeenNthCalledWith(1, {
      where: { OR: [{ actorId: 'user-1' }, { listingId: { in: ids } }] },
      data: { reasonText: null },
    });
    expect(updateMany).toHaveBeenNthCalledWith(2, {
      where: { actorId: 'user-1' }, data: { actorId: 'anon-1' },
    });
    expect(updateMany).toHaveBeenCalledTimes(2);
  });
});
