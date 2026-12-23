import { AfterSaleStatus } from '@prisma/client';
import {
  assertAfterSaleTransition,
  canTransitionAfterSale,
  InvalidAfterSaleTransitionError,
  isTerminalAfterSaleStatus,
} from './after-sale-status';

describe('after-sale-status', () => {
  it('allows the documented workflow transitions', () => {
    expect(
      canTransitionAfterSale(
        AfterSaleStatus.PENDING_REVIEW,
        AfterSaleStatus.PROCESSING,
      ),
    ).toBe(true);
    expect(
      canTransitionAfterSale(
        AfterSaleStatus.PROCESSING,
        AfterSaleStatus.WAITING_EXTERNAL,
      ),
    ).toBe(true);
    expect(
      canTransitionAfterSale(
        AfterSaleStatus.WAITING_EXTERNAL,
        AfterSaleStatus.COMPLETED,
      ),
    ).toBe(true);
    expect(
      canTransitionAfterSale(
        AfterSaleStatus.WAITING_EXTERNAL,
        AfterSaleStatus.PROCESSING,
      ),
    ).toBe(true);
  });

  it('rejects skipping review and terminal transitions', () => {
    expect(() =>
      assertAfterSaleTransition(
        AfterSaleStatus.PENDING_REVIEW,
        AfterSaleStatus.COMPLETED,
      ),
    ).toThrow(InvalidAfterSaleTransitionError);
    expect(
      canTransitionAfterSale(
        AfterSaleStatus.COMPLETED,
        AfterSaleStatus.PROCESSING,
      ),
    ).toBe(false);
    expect(
      canTransitionAfterSale(
        AfterSaleStatus.REJECTED,
        AfterSaleStatus.COMPLETED,
      ),
    ).toBe(false);
  });

  it('identifies terminal statuses', () => {
    expect(isTerminalAfterSaleStatus(AfterSaleStatus.COMPLETED)).toBe(true);
    expect(isTerminalAfterSaleStatus(AfterSaleStatus.REJECTED)).toBe(true);
    expect(isTerminalAfterSaleStatus(AfterSaleStatus.PROCESSING)).toBe(false);
  });
});
