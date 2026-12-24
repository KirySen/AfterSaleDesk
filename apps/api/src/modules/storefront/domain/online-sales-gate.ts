export interface OnlineSalesGateInput {
  enabled: boolean;
  approvalRef?: string | null;
  market?: string | null;
  runtimeFlag?: string | null;
}

export interface OnlineSalesState {
  enabled: boolean;
  checkoutAvailable: boolean;
  reason: string;
}

/**
 * Online sales stay closed unless a written compliance conclusion for the
 * target market is recorded AND the platform-level runtime switch is on.
 * When both are present, the catalog opens cart, ordering, mock payment and
 * fulfillment flows for the merchant storefront.
 */
export function resolveOnlineSalesState(
  input: OnlineSalesGateInput,
): OnlineSalesState {
  if (input.runtimeFlag !== 'true') {
    return {
      enabled: false,
      checkoutAvailable: false,
      reason: '当前版本仅支持商品展示与人工服务，线上交易能力未启用。',
    };
  }
  if (!input.enabled) {
    return {
      enabled: false,
      checkoutAvailable: false,
      reason: '商户尚未开启线上交易。',
    };
  }
  const approvalRef = input.approvalRef?.trim();
  const market = input.market?.trim();
  if (!approvalRef || !market) {
    return {
      enabled: false,
      checkoutAvailable: false,
      reason: '缺少目标市场书面合规结论及适用市场记录，线上交易保持关闭。',
    };
  }
  return {
    enabled: true,
    checkoutAvailable: true,
    reason: `已记录 ${market} 市场合规结论（${approvalRef}）；线上交易已开放，支持购物车、下单、模拟支付与配送。`,
  };
}
