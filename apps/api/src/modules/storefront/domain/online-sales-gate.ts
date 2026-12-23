export interface OnlineSalesGateInput {
  enabled: boolean;
  approvalRef?: string | null;
  market?: string | null;
  runtimeFlag?: string | null;
}

export interface OnlineSalesState {
  enabled: boolean;
  reason: string;
}

/**
 * Online sales stay closed unless a written compliance conclusion for the
 * target market is recorded AND the platform-level runtime switch is on.
 * The current release only ships catalog browsing; checkout is not exposed.
 */
export function resolveOnlineSalesState(
  input: OnlineSalesGateInput,
): OnlineSalesState {
  if (input.runtimeFlag !== 'true') {
    return {
      enabled: false,
      reason: '当前版本仅支持商品展示与人工服务，线上交易能力未启用。',
    };
  }
  if (!input.enabled) {
    return {
      enabled: false,
      reason: '商户尚未开启线上交易。',
    };
  }
  const approvalRef = input.approvalRef?.trim();
  const market = input.market?.trim();
  if (!approvalRef || !market) {
    return {
      enabled: false,
      reason: '缺少目标市场书面合规结论及适用市场记录，线上交易保持关闭。',
    };
  }
  return {
    enabled: true,
    reason: `已记录 ${market} 市场合规结论（${approvalRef}）；当前版本仍未开放在线下单。`,
  };
}
