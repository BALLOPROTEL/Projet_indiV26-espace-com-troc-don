import type { NotificationPrismaService } from '../prisma/prisma.service';
import { PrivacyService } from './privacy.service';
import { privacySubjectKey } from './privacy-subject-lock';

describe('Notification PrivacyService', () => {
  const tx = {
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
  };
  const transaction = jest.fn(async (callback: (value: typeof tx) => Promise<unknown>) => callback(tx));
  const prisma = { $transaction: transaction } as unknown as NotificationPrismaService;
  const service = new PrivacyService(prisma);

  beforeEach(() => {
    jest.resetAllMocks();
    transaction.mockImplementation(async callback => callback(tx));
    tx.$queryRaw.mockResolvedValue([{ locked: 1 }]);
  });

  it('records a monotonic cutoff and removes identifying events in the same transaction', async () => {
    tx.$executeRaw.mockResolvedValueOnce(1).mockResolvedValueOnce(3);
    await expect(service.anonymize('user-sub-1')).resolves.toEqual({ eventsRemoved: 3 });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw.mock.calls[0][1]).toBe(privacySubjectKey('user-sub-1'));
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.$executeRaw.mock.calls[0][0].join(' ')).toContain('GREATEST');
    expect(tx.$executeRaw.mock.calls[0][1]).toBe(privacySubjectKey('user-sub-1'));
    expect(tx.$executeRaw.mock.calls[1][1]).toBe('user-sub-1');
  });

  it('propagates a failed cutoff write without deleting existing events', async () => {
    tx.$executeRaw.mockRejectedValueOnce(new Error('cutoff write failed'));
    await expect(service.anonymize('user-sub-1')).rejects.toThrow('cutoff write failed');
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });
});
