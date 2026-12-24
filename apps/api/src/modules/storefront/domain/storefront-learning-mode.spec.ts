import { isStorefrontLearningMode } from './storefront-learning-mode';

describe('isStorefrontLearningMode', () => {
  it('enables all-product practice only for non-production mock environments', () => {
    expect(isStorefrontLearningMode({ nodeEnv: 'development' })).toBe(true);
    expect(
      isStorefrontLearningMode({
        nodeEnv: 'development',
        paymentDriver: 'mock',
        configured: 'true',
      }),
    ).toBe(true);
  });

  it('never enables the bypass in tests, production, or Alipay mode', () => {
    expect(isStorefrontLearningMode({ nodeEnv: 'test' })).toBe(false);
    expect(isStorefrontLearningMode({ nodeEnv: 'production' })).toBe(false);
    expect(
      isStorefrontLearningMode({
        nodeEnv: 'development',
        paymentDriver: 'alipay',
        configured: 'true',
      }),
    ).toBe(false);
    expect(
      isStorefrontLearningMode({
        nodeEnv: 'development',
        configured: 'false',
      }),
    ).toBe(false);
  });
});
