import { generateStorefrontOrderNo } from './order-number';

describe('generateStorefrontOrderNo', () => {
  it('creates a timestamp-based order number made only of digits', () => {
    const orderNo = generateStorefrontOrderNo(
      new Date('2026-12-25T09:30:45.123Z'),
    );

    expect(orderNo).toMatch(/^\d{22}$/);
    expect(orderNo.startsWith('20261225093045')).toBe(true);
  });
});
