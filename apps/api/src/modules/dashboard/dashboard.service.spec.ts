import {
  AfterSaleStatus,
  AfterSaleType,
  OrderStatus,
  TicketPriority,
  TicketStatus,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { DashboardService } from './dashboard.service';

describe('DashboardService', () => {
  const count = jest.fn();
  const groupBy = jest.fn();
  const orderCount = jest.fn();
  const orderGroupBy = jest.fn();
  const orderAggregate = jest.fn();
  const customerCount = jest.fn();
  const afterSaleCount = jest.fn();
  const afterSaleGroupBy = jest.fn();
  const followUpCount = jest.fn();
  const queryRaw = jest.fn();
  let service: DashboardService;

  beforeEach(() => {
    jest.clearAllMocks();
    count
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(1);
    orderCount.mockResolvedValueOnce(5).mockResolvedValueOnce(2);
    orderGroupBy.mockResolvedValueOnce([
      { status: OrderStatus.PAID, _count: { _all: 4 } },
      { status: OrderStatus.SHIPPED, _count: { _all: 1 } },
    ]);
    orderAggregate.mockResolvedValueOnce({ _sum: { amount: 1280.5 } });
    customerCount.mockResolvedValueOnce(4);
    afterSaleCount.mockResolvedValueOnce(2);
    afterSaleGroupBy
      .mockResolvedValueOnce([
        { status: AfterSaleStatus.PROCESSING, _count: { _all: 1 } },
        { status: AfterSaleStatus.COMPLETED, _count: { _all: 1 } },
      ])
      .mockResolvedValueOnce([
        { type: AfterSaleType.REFUND, _count: { _all: 1 } },
        { type: AfterSaleType.EXCHANGE, _count: { _all: 1 } },
      ]);
    followUpCount
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(3);
    groupBy
      .mockResolvedValueOnce([
        { status: TicketStatus.OPEN, _count: { _all: 2 } },
        { status: TicketStatus.RESOLVED, _count: { _all: 1 } },
      ])
      .mockResolvedValueOnce([
        { priority: TicketPriority.NORMAL, _count: { _all: 3 } },
      ]);
    queryRaw.mockResolvedValue([
      {
        averageFirstResponseMinutes: '12.6',
        averageResolutionMinutes: '42.4',
        resolvedOnTimeCount: 1n,
        resolvedCount: 1n,
      },
    ]);
    service = new DashboardService({
      ticket: { count, groupBy },
      order: { count: orderCount, groupBy: orderGroupBy, aggregate: orderAggregate },
      customer: { count: customerCount },
      afterSaleRequest: { count: afterSaleCount, groupBy: afterSaleGroupBy },
      followUpTask: { count: followUpCount },
      $queryRaw: queryRaw,
    } as unknown as PrismaService);
  });

  it('uses tenant-scoped database aggregates for dashboard metrics', async () => {
    const result = await service.summary({
      id: 'admin-1',
      tenantId: 'tenant-1',
      role: UserRole.ADMIN,
    });

    expect(result).toEqual({
      total: 3,
      byStatus: {
        OPEN: 2,
        ASSIGNED: 0,
        IN_PROGRESS: 0,
        WAITING_CUSTOMER: 0,
        RESOLVED: 1,
        CLOSED: 0,
      },
      byPriority: { LOW: 0, NORMAL: 3, HIGH: 0, URGENT: 0 },
      sla: {
        averageFirstResponseMinutes: 13,
        averageResolutionMinutes: 42,
        overdueOpenCount: 1,
        resolvedWithinSlaPercent: 100,
      },
      orders: {
        total: 5,
        totalAmount: 1280.5,
        last7Days: 2,
        byStatus: {
          PENDING_CONFIRMATION: 0,
          PENDING_PAYMENT: 0,
          PAID: 4,
          SHIPPED: 1,
          FULFILLED: 0,
          COMPLETED: 0,
          CANCELLED: 0,
          REFUNDED: 0,
        },
      },
      customers: { total: 4 },
      afterSales: {
        total: 2,
        byStatus: {
          PENDING_REVIEW: 0,
          PROCESSING: 1,
          WAITING_EXTERNAL: 0,
          COMPLETED: 1,
          REJECTED: 0,
        },
        byType: {
          RETURN: 0,
          REFUND: 1,
          EXCHANGE: 1,
          RESEND: 0,
          OTHER: 0,
        },
      },
      followUps: { pending: 2, overdue: 1, completed: 3 },
    });
    expect(count).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ where: { tenantId: 'tenant-1' } }),
    );
    expect(groupBy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ where: { tenantId: 'tenant-1' } }),
    );
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });
});
