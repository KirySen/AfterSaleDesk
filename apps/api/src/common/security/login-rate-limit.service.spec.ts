import { HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LoginRateLimitService } from './login-rate-limit.service';

describe('LoginRateLimitService', () => {
  let service: LoginRateLimitService;

  beforeEach(() => {
    service = new LoginRateLimitService({
      get: () => undefined,
    } as unknown as ConfigService);
  });

  it('limits repeated attempts by a hashed identity key', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(
        service.consume('customer', 'tenant-1:+15555550100'),
      ).resolves.toBeUndefined();
    }
    const error = await service
      .consume('customer', 'tenant-1:+15555550100')
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
    expect((error as HttpException).getResponse()).toMatchObject({
      code: 'TOO_MANY_LOGIN_ATTEMPTS',
    });
  });

  it('keeps tenant identities isolated and clears the counter after success', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await service.consume('employee', 'tenant-1:agent@example.com');
    }
    await service.consume('employee', 'tenant-2:agent@example.com');

    await service.reset('employee', 'tenant-1:agent@example.com');
    await expect(
      service.consume('employee', 'tenant-1:agent@example.com'),
    ).resolves.toBeUndefined();
  });
});
