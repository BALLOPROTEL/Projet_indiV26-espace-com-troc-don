import { ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ObjectStorageService } from '../storage/object-storage.service';
import { HealthController } from './health.controller';

describe('Catalog HealthController', () => {
  const prisma = { ping: jest.fn() };
  const storage = { assertReady: jest.fn() };
  const controller = new HealthController(
    prisma as unknown as PrismaService,
    storage as unknown as ObjectStorageService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.ping.mockResolvedValue(undefined);
    storage.assertReady.mockResolvedValue(undefined);
  });

  it('reports liveness without checking dependencies', () => {
    expect(controller.live()).toEqual({
      status: 'ok',
      service: 'catalog-service',
    });
    expect(prisma.ping).not.toHaveBeenCalled();
    expect(storage.assertReady).not.toHaveBeenCalled();
  });

  it('requires PostgreSQL and MinIO for readiness', async () => {
    await expect(controller.ready()).resolves.toEqual({
      status: 'ready',
      service: 'catalog-service',
      dependencies: ['postgresql:catalog', 'minio'],
    });
    expect(prisma.ping).toHaveBeenCalledTimes(1);
    expect(storage.assertReady).toHaveBeenCalledTimes(1);
  });

  it('returns a sanitized 503 when PostgreSQL is unavailable', async () => {
    prisma.ping.mockRejectedValue(new Error('private database diagnostic'));
    const result = controller.ready();
    await expect(result).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(result).rejects.toMatchObject({
      status: 503,
      response: {
        status: 'unavailable',
        service: 'catalog-service',
        unavailable: ['postgresql:catalog'],
      },
    });
    await expect(result).rejects.not.toThrow('private database diagnostic');
    expect(storage.assertReady).toHaveBeenCalledTimes(1);
  });

  it('preserves the existing 503 when MinIO is unavailable', async () => {
    const unavailable = new ServiceUnavailableException(
      'Object storage bucket is unavailable',
    );
    storage.assertReady.mockRejectedValue(unavailable);
    await expect(controller.ready()).rejects.toBe(unavailable);
    expect(prisma.ping).toHaveBeenCalledTimes(1);
  });
});
