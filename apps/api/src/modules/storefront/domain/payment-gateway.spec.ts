import { ConfigService } from '@nestjs/config';
import {
  AlipayPaymentGateway,
  MockPaymentGateway,
} from './payment-gateway';

function config(values: Record<string, string | undefined>) {
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

describe('MockPaymentGateway', () => {
  it('rejects unsupported payment drivers and accepts the mock driver', () => {
    expect(() => new MockPaymentGateway(config({ PAYMENT_DRIVER: 'stripe' }))).toThrow(
      'Unsupported PAYMENT_DRIVER',
    );
    expect(new MockPaymentGateway(config({})).driver).toBe('mock');
    expect(new MockPaymentGateway(config({ PAYMENT_DRIVER: 'mock' })).driver).toBe(
      'mock',
    );
  });

  it('creates pending intents and confirms success, failure and refund', async () => {
    const gateway = new MockPaymentGateway(config({ PAYMENT_DRIVER: 'mock' }));
    const intent = await gateway.createPayment({
      tenantId: 'tenant-1',
      orderId: 'order-1',
      orderNo: 'SF1',
      paymentId: 'payment-1',
      customerId: 'customer-1',
      amount: '88.00',
      currency: 'CNY',
    });
    expect(intent.providerPaymentId).toMatch(/^mock_order-1_/);
    await expect(
      gateway.confirmPayment({
        providerPaymentId: intent.providerPaymentId,
        outcome: 'SUCCESS',
      }),
    ).resolves.toEqual({ status: 'PAID' });
    await expect(
      gateway.confirmPayment({
        providerPaymentId: intent.providerPaymentId,
        outcome: 'FAIL',
      }),
    ).resolves.toEqual({
      status: 'FAILED',
      failureReason: '模拟支付被拒绝',
    });
    await expect(
      gateway.refundPayment({
        providerPaymentId: intent.providerPaymentId,
        orderNo: 'SF1',
        amount: '88.00',
        currency: 'CNY',
      }),
    ).resolves.toMatchObject({ status: 'REFUNDED', refundedAt: expect.any(Date) });
  });
});

describe('AlipayPaymentGateway', () => {
  it('fails closed until the approved merchant credentials and HTTPS URLs are configured', () => {
    expect(() => new AlipayPaymentGateway(config({}))).toThrow(
      'ALIPAY_PRIVATE_KEY is required',
    );
    expect(
      () =>
        new AlipayPaymentGateway(
          config({
            ALIPAY_PRIVATE_KEY: 'test',
            ALIPAY_PUBLIC_KEY: 'test',
            ALIPAY_APP_ID: 'test-app',
            ALIPAY_NOTIFY_URL: 'http://example.test/notify',
            ALIPAY_RETURN_URL: 'https://example.test/return',
          }),
        ),
    ).toThrow('必须使用 HTTPS');
  });
});
