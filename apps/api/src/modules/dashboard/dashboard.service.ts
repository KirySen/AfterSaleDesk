import { Injectable } from '@nestjs/common';
import {
  AfterSaleStatus,
  AfterSaleType,
  FollowUpStatus,
  OrderStatus,
  TicketPriority,
  TicketStatus,
} from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { TicketActor } from '../ticket/ticket.service';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(actor: TicketActor) {
    const tenantWhere = { tenantId: actor.tenantId };
    const now = new Date();
    const last7Days = new Date(now.getTime() - 7 * 86_400_000);
    const [
      total,
      statusGroups,
      priorityGroups,
      slaRows,
      overdueOpenCount,
      orderTotal,
      orderStatusGroups,
      orderAmountAggregate,
      ordersLast7Days,
      customerTotal,
      afterSaleTotal,
      afterSaleStatusGroups,
      afterSaleTypeGroups,
      followUpPending,
      followUpOverdue,
      followUpCompleted,
    ] = await Promise.all([
        this.prisma.ticket.count({ where: tenantWhere }),
        this.prisma.ticket.groupBy({
          by: ['status'],
          where: tenantWhere,
          _count: { _all: true },
        }),
        this.prisma.ticket.groupBy({
          by: ['priority'],
          where: tenantWhere,
          _count: { _all: true },
        }),
        this.prisma.$queryRaw<
          Array<{
            averageFirstResponseMinutes: number | string | null;
            averageResolutionMinutes: number | string | null;
            resolvedOnTimeCount: bigint | number;
            resolvedCount: bigint | number;
          }>
        >`
          SELECT
            AVG(EXTRACT(EPOCH FROM ("firstResponseAt" - "createdAt")) / 60)
              FILTER (WHERE "firstResponseAt" IS NOT NULL) AS "averageFirstResponseMinutes",
            AVG(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")) / 60)
              FILTER (WHERE "resolvedAt" IS NOT NULL) AS "averageResolutionMinutes",
            COUNT(*) FILTER (
              WHERE "resolvedAt" IS NOT NULL AND "resolvedAt" <= "slaDueAt"
            ) AS "resolvedOnTimeCount",
            COUNT(*) FILTER (WHERE "resolvedAt" IS NOT NULL) AS "resolvedCount"
          FROM "Ticket"
          WHERE "tenantId" = ${actor.tenantId}
        `,
        this.prisma.ticket.count({
          where: {
            ...tenantWhere,
            status: { notIn: [TicketStatus.RESOLVED, TicketStatus.CLOSED] },
            slaDueAt: { lt: now },
          },
        }),
        this.prisma.order.count({ where: tenantWhere }),
        this.prisma.order.groupBy({
          by: ['status'],
          where: tenantWhere,
          _count: { _all: true },
        }),
        this.prisma.order.aggregate({
          where: tenantWhere,
          _sum: { amount: true },
        }),
        this.prisma.order.count({
          where: { ...tenantWhere, placedAt: { gte: last7Days } },
        }),
        this.prisma.customer.count({ where: tenantWhere }),
        this.prisma.afterSaleRequest.count({ where: tenantWhere }),
        this.prisma.afterSaleRequest.groupBy({
          by: ['status'],
          where: tenantWhere,
          _count: { _all: true },
        }),
        this.prisma.afterSaleRequest.groupBy({
          by: ['type'],
          where: tenantWhere,
          _count: { _all: true },
        }),
        this.prisma.followUpTask.count({
          where: { ...tenantWhere, status: FollowUpStatus.PENDING },
        }),
        this.prisma.followUpTask.count({
          where: {
            ...tenantWhere,
            status: FollowUpStatus.PENDING,
            dueAt: { lt: now },
          },
        }),
        this.prisma.followUpTask.count({
          where: { ...tenantWhere, status: FollowUpStatus.COMPLETED },
        }),
      ]);

    const byStatus = Object.fromEntries(
      Object.values(TicketStatus).map((status) => [status, 0]),
    ) as Record<TicketStatus, number>;
    const byPriority = Object.fromEntries(
      Object.values(TicketPriority).map((priority) => [priority, 0]),
    ) as Record<TicketPriority, number>;
    for (const group of statusGroups) {
      byStatus[group.status] = group._count._all;
    }
    for (const group of priorityGroups) {
      byPriority[group.priority] = group._count._all;
    }
    const byOrderStatus = Object.fromEntries(
      Object.values(OrderStatus).map((status) => [status, 0]),
    ) as Record<OrderStatus, number>;
    for (const group of orderStatusGroups) {
      byOrderStatus[group.status] = group._count._all;
    }
    const byAfterSaleStatus = Object.fromEntries(
      Object.values(AfterSaleStatus).map((status) => [status, 0]),
    ) as Record<AfterSaleStatus, number>;
    for (const group of afterSaleStatusGroups) {
      byAfterSaleStatus[group.status] = group._count._all;
    }
    const byAfterSaleType = Object.fromEntries(
      Object.values(AfterSaleType).map((type) => [type, 0]),
    ) as Record<AfterSaleType, number>;
    for (const group of afterSaleTypeGroups) {
      byAfterSaleType[group.type] = group._count._all;
    }
    const sla = slaRows[0];
    const resolvedCount = Number(sla?.resolvedCount ?? 0);

    return {
      total,
      byStatus,
      byPriority,
      sla: {
        averageFirstResponseMinutes:
          sla?.averageFirstResponseMinutes == null
            ? null
            : Math.round(Number(sla.averageFirstResponseMinutes)),
        averageResolutionMinutes:
          sla?.averageResolutionMinutes == null
            ? null
            : Math.round(Number(sla.averageResolutionMinutes)),
        overdueOpenCount,
        resolvedWithinSlaPercent:
          resolvedCount === 0
            ? null
            : Math.round(
                (Number(sla?.resolvedOnTimeCount ?? 0) / resolvedCount) * 100,
              ),
      },
      orders: {
        total: orderTotal,
        totalAmount: orderAmountAggregate._sum.amount,
        last7Days: ordersLast7Days,
        byStatus: byOrderStatus,
      },
      customers: {
        total: customerTotal,
      },
      afterSales: {
        total: afterSaleTotal,
        byStatus: byAfterSaleStatus,
        byType: byAfterSaleType,
      },
      followUps: {
        pending: followUpPending,
        overdue: followUpOverdue,
        completed: followUpCompleted,
      },
    };
  }
}
