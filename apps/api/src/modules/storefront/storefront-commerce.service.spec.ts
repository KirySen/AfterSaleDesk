import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/database/prisma.service';
import { type PaymentGateway } from './domain/payment-gateway';
import { StorefrontCommerceService } from './storefront-commerce.service';

describe('StorefrontCommerceService stock reservation release schedule', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('releases expired reservations periodically and stops when destroyed', async () => {
    jest.useFakeTimers();
    const config = {
      get: (key: string) =>
        key === 'STOREFRONT_STOCK_RELEASE_INTERVAL_MS' ? '1000' : undefined,
    } as ConfigService;
    const service = new StorefrontCommerceService(
      {} as PrismaService,
      config,
      {} as PaymentGateway,
    );
    const release = jest
      .spyOn(service, 'releaseExpiredStockReservations')
      .mockResolvedValue({ released: 0 });

    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(1000);
    expect(release).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(2000);
    expect(release).toHaveBeenCalledTimes(3);

    service.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(3000);
    expect(release).toHaveBeenCalledTimes(3);
  });

  it('does not schedule the timer when the interval is disabled', async () => {
    jest.useFakeTimers();
    const config = {
      get: (key: string) =>
        key === 'STOREFRONT_STOCK_RELEASE_INTERVAL_MS' ? '0' : undefined,
    } as ConfigService;
    const service = new StorefrontCommerceService(
      {} as PrismaService,
      config,
      {} as PaymentGateway,
    );
    const release = jest
      .spyOn(service, 'releaseExpiredStockReservations')
      .mockResolvedValue({ released: 0 });

    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(5000);
    expect(release).not.toHaveBeenCalled();
    service.onModuleDestroy();
  });
});
