import { HttpException } from '@nestjs/common';
import { EmailVerificationRateLimitService } from './email-verification-rate-limit.service';

describe('EmailVerificationRateLimitService', () => {
  it('limits verification code sends per tenant + email and allows a reset', async () => {
    const service = new EmailVerificationRateLimitService();
    for (let index = 0; index < 5; index += 1) {
      await service.consume('email-code:tenant-email', 'tenant-a:member@example.test');
    }
    await expect(
      service.consume('email-code:tenant-email', 'tenant-a:member@example.test'),
    ).rejects.toMatchObject({
      response: { code: 'TOO_MANY_EMAIL_CODE_REQUESTS' },
    });
    await expect(
      service.consume('email-code:tenant-email', 'tenant-a:other@example.test'),
    ).resolves.toBeUndefined();

    await service.reset('email-code:tenant-email', 'tenant-a:member@example.test');
    await expect(
      service.consume('email-code:tenant-email', 'tenant-a:member@example.test'),
    ).resolves.toBeUndefined();
  });

  it('limits verification code sends per IP', async () => {
    const service = new EmailVerificationRateLimitService();
    for (let index = 0; index < 60; index += 1) {
      await service.consume('email-code:ip', '127.0.0.1');
    }
    const error = await service
      .consume('email-code:ip', '127.0.0.1')
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
  });
});
