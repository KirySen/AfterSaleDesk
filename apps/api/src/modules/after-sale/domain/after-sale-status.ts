import { AfterSaleStatus } from '@prisma/client';

const transitions: Readonly<
  Record<AfterSaleStatus, readonly AfterSaleStatus[]>
> = {
  [AfterSaleStatus.PENDING_REVIEW]: [
    AfterSaleStatus.PROCESSING,
    AfterSaleStatus.REJECTED,
  ],
  [AfterSaleStatus.PROCESSING]: [
    AfterSaleStatus.WAITING_EXTERNAL,
    AfterSaleStatus.COMPLETED,
    AfterSaleStatus.REJECTED,
  ],
  [AfterSaleStatus.WAITING_EXTERNAL]: [
    AfterSaleStatus.PROCESSING,
    AfterSaleStatus.COMPLETED,
    AfterSaleStatus.REJECTED,
  ],
  [AfterSaleStatus.COMPLETED]: [],
  [AfterSaleStatus.REJECTED]: [],
};

export class InvalidAfterSaleTransitionError extends Error {
  readonly code = 'INVALID_AFTER_SALE_TRANSITION';

  constructor(
    readonly from: AfterSaleStatus,
    readonly to: AfterSaleStatus,
  ) {
    super(`After-sale request cannot transition from ${from} to ${to}`);
    this.name = 'InvalidAfterSaleTransitionError';
  }
}

export function canTransitionAfterSale(
  from: AfterSaleStatus,
  to: AfterSaleStatus,
): boolean {
  return transitions[from]?.includes(to) ?? false;
}

export function assertAfterSaleTransition(
  from: AfterSaleStatus,
  to: AfterSaleStatus,
): void {
  if (!canTransitionAfterSale(from, to)) {
    throw new InvalidAfterSaleTransitionError(from, to);
  }
}

export function isTerminalAfterSaleStatus(status: AfterSaleStatus): boolean {
  return (
    status === AfterSaleStatus.COMPLETED || status === AfterSaleStatus.REJECTED
  );
}
