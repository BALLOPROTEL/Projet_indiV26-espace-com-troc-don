import { ServiceUnavailableException } from '@nestjs/common';
import { MarketplaceEventPublisher } from '../events/event-publisher.service';
import { PrismaService } from '../prisma/prisma.service';
import { HealthController } from './health.controller';

describe('Marketplace HealthController', () => {
  const prisma = { ping: jest.fn() };
  const events = { isReady: jest.fn() };
  const controller = new HealthController(
    prisma as unknown as PrismaService,
    events as unknown as MarketplaceEventPublisher,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.ping.mockResolvedValue(undefined);
    events.isReady.mockReturnValue(true);
  });

  it('reports liveness without checking dependencies', () => {
    expect(controller.live()).toEqual({
      status: 'ok',
      service: 'marketplace-service',
    });
    expect(prisma.ping).not.toHaveBeenCalled();
    expect(events.isReady).not.toHaveBeenCalled();
  });

  it('requires PostgreSQL and RabbitMQ for readiness', async () => {
    await expect(controller.ready()).resolves.toEqual({
      status: 'ready',
      service: 'marketplace-service',
      dependencies: ['postgresql:marketplace', 'rabbitmq'],
    });
    expect(prisma.ping).toHaveBeenCalledTimes(1);
    expect(events.isReady).toHaveBeenCalledTimes(1);
  });

  it('returns a sanitized 503 when PostgreSQL is unavailable', async () => {
    prisma.ping.mockRejectedValue(new Error('private database diagnostic'));
    const result = controller.ready();
    await expect(result).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(result).rejects.toMatchObject({
      status: 503,
      response: {
        status: 'unavailable',
        service: 'marketplace-service',
        unavailable: ['postgresql:marketplace'],
      },
    });
    await expect(result).rejects.not.toThrow('private database diagnostic');
    expect(events.isReady).not.toHaveBeenCalled();
  });

  it('returns 503 when the RabbitMQ publisher is unavailable', async () => {
    events.isReady.mockReturnValue(false);
    const result = controller.ready();
    await expect(result).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(result).rejects.toMatchObject({
      status: 503,
      response: {
        status: 'unavailable',
        service: 'marketplace-service',
        unavailable: ['rabbitmq'],
      },
    });
    expect(prisma.ping).toHaveBeenCalledTimes(1);
  });
});
