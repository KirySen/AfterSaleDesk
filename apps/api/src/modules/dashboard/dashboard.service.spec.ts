import { TicketPriority, TicketStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { DashboardService } from './dashboard.service';

describe('DashboardService', () => {
  const count = jest.fn();
  const groupBy = jest.fn();
  const queryRaw = jest.fn();
  let service: DashboardService;

  beforeEach(() => {
    jest.clearAllMocks();
    count
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(1);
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
