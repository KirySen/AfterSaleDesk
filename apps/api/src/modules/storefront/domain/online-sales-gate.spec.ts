import { resolveOnlineSalesState } from './online-sales-gate';

describe('resolveOnlineSalesState', () => {
  it('stays disabled when the platform runtime switch is off', () => {
    expect(
      resolveOnlineSalesState({
        enabled: true,
        approvalRef: 'LEGAL-2026-01',
        market: 'CN',
        runtimeFlag: 'false',
      }),
    ).toEqual({
      enabled: false,
      checkoutAvailable: false,
      reason: '当前版本仅支持商品展示与人工服务，线上交易能力未启用。',
    });
  });

  it('requires an approval reference and target market even when enabled', () => {
    expect(
      resolveOnlineSalesState({
        enabled: true,
        approvalRef: ' ',
        market: 'CN',
        runtimeFlag: 'true',
      }).enabled,
    ).toBe(false);
    expect(
      resolveOnlineSalesState({
        enabled: true,
        approvalRef: 'LEGAL-2026-01',
        market: '',
        runtimeFlag: 'true',
      }).enabled,
    ).toBe(false);
  });

  it('reports authorized only when every requirement is present', () => {
    const state = resolveOnlineSalesState({
      enabled: true,
      approvalRef: 'LEGAL-2026-01',
      market: '日本',
      runtimeFlag: 'true',
    });
    expect(state.enabled).toBe(true);
    expect(state.checkoutAvailable).toBe(true);
    expect(state.reason).toContain('日本');
    expect(state.reason).toContain('LEGAL-2026-01');
  });

  it('remains disabled for a merchant without explicit opt-in', () => {
    expect(
      resolveOnlineSalesState({
        enabled: false,
        approvalRef: 'LEGAL-2026-01',
        market: 'CN',
        runtimeFlag: 'true',
      }).enabled,
    ).toBe(false);
  });
});
