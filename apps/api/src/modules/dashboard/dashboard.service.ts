import { BadRequestException, Injectable } from '@nestjs/common';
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

  async monthlyReport(actor: TicketActor, month?: string) {
    const selectedMonth = month ?? this.monthKey(new Date());
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(selectedMonth)) {
      throw new BadRequestException('月份格式应为 YYYY-MM');
    }

    const [year, monthNumber] = selectedMonth.split('-').map(Number);
    const rangeStart = new Date(Date.UTC(year, monthNumber - 12, 1));
    const rangeEnd = new Date(Date.UTC(year, monthNumber, 1));
    const tenantWhere = { tenantId: actor.tenantId };

    const [orders, tickets, afterSales, payments] = await Promise.all([
      this.prisma.order.findMany({
        where: {
          ...tenantWhere,
          placedAt: { gte: rangeStart, lt: rangeEnd },
        },
        select: {
          placedAt: true,
          status: true,
          amount: true,
          currency: true,
          payments: { select: { status: true }, take: 1 },
        },
      }),
      this.prisma.ticket.findMany({
        where: {
          ...tenantWhere,
          createdAt: { gte: rangeStart, lt: rangeEnd },
        },
        select: { createdAt: true },
      }),
      this.prisma.afterSaleRequest.findMany({
        where: {
          ...tenantWhere,
          createdAt: { gte: rangeStart, lt: rangeEnd },
        },
        select: { createdAt: true, status: true, type: true },
      }),
      this.prisma.payment.findMany({
        where: {
          ...tenantWhere,
          OR: [
            { paidAt: { gte: rangeStart, lt: rangeEnd } },
            { refundedAt: { gte: rangeStart, lt: rangeEnd } },
          ],
        },
        select: {
          amount: true,
          currency: true,
          status: true,
          paidAt: true,
          refundedAt: true,
        },
      }),
    ]);

    const monthKeys = Array.from({ length: 12 }, (_, index) => {
      const date = new Date(Date.UTC(year, monthNumber - 12 + index, 1));
      return this.monthKey(date);
    });
    const buckets = new Map(
      monthKeys.map((key) => [
        key,
        {
          month: key,
          orderCount: 0,
          paidCount: 0,
          completedCount: 0,
          refundedCount: 0,
          grossRevenue: 0,
          refundAmount: 0,
          ticketCount: 0,
          afterSaleCount: 0,
        },
      ]),
    );

    const paidStatuses = new Set<OrderStatus>([
      OrderStatus.PAID,
      OrderStatus.SHIPPED,
      OrderStatus.FULFILLED,
      OrderStatus.COMPLETED,
      OrderStatus.REFUNDED,
    ]);
    for (const order of orders) {
      const bucket = buckets.get(this.monthKey(order.placedAt));
      if (!bucket) continue;
      bucket.orderCount += 1;
      const isPaid = paidStatuses.has(order.status);
      if (isPaid) {
        bucket.paidCount += 1;
      }
      if (order.status === OrderStatus.COMPLETED) bucket.completedCount += 1;
      if (order.status === OrderStatus.REFUNDED) bucket.refundedCount += 1;

      const hasSettledPayment = order.payments.some(
        (payment) => payment.status === 'PAID' || payment.status === 'REFUNDED',
      );
      if (!hasSettledPayment && order.status === OrderStatus.REFUNDED) {
        bucket.grossRevenue += Number(order.amount);
        bucket.refundAmount += Number(order.amount);
      } else if (!hasSettledPayment && isPaid) {
        bucket.grossRevenue += Number(order.amount);
      }
    }

    for (const payment of payments) {
      if (payment.status !== 'PAID' && payment.status !== 'REFUNDED') continue;
      if (payment.paidAt) {
        const bucket = buckets.get(this.monthKey(payment.paidAt));
        if (bucket) bucket.grossRevenue += Number(payment.amount);
      }
      if (payment.status === 'REFUNDED' && payment.refundedAt) {
        const bucket = buckets.get(this.monthKey(payment.refundedAt));
        if (bucket) bucket.refundAmount += Number(payment.amount);
      }
    }

    for (const ticket of tickets) {
      const bucket = buckets.get(this.monthKey(ticket.createdAt));
      if (bucket) bucket.ticketCount += 1;
    }

    const statusValues = Object.values(AfterSaleStatus);
    const typeValues = Object.values(AfterSaleType);
    const afterSaleByStatus = Object.fromEntries(
      statusValues.map((status) => [status, 0]),
    ) as Record<AfterSaleStatus, number>;
    const afterSaleByType = Object.fromEntries(
      typeValues.map((type) => [type, 0]),
    ) as Record<AfterSaleType, number>;
    for (const afterSale of afterSales) {
      const bucket = buckets.get(this.monthKey(afterSale.createdAt));
      if (!bucket) continue;
      bucket.afterSaleCount += 1;
      if (this.monthKey(afterSale.createdAt) === selectedMonth) {
        afterSaleByStatus[afterSale.status] += 1;
        afterSaleByType[afterSale.type] += 1;
      }
    }

    const series = monthKeys.map((key) => {
      const bucket = buckets.get(key)!;
      const grossRevenue = this.money(bucket.grossRevenue);
      const refundAmount = this.money(bucket.refundAmount);
      return {
        ...bucket,
        grossRevenue,
        refundAmount,
        netRevenue: this.money(grossRevenue - refundAmount),
      };
    });
    const current = series.find((item) => item.month === selectedMonth)!;
    const currencies = [
      ...new Set([
        ...orders.map((order) => order.currency),
        ...payments.map((payment) => payment.currency),
      ]),
    ];

    return {
      month: selectedMonth,
      series,
      current: {
        ...current,
        afterSaleByStatus,
        afterSaleByType,
      },
      currency:
        currencies.length > 1 ? 'MIXED' : (currencies[0] ?? 'CNY'),
      revenueBasis:
        '订单量按下单月份；成交额按支付时间，退款按退款时间。没有支付记录的订单按订单状态和下单月份估算。',
    };
  }

  private monthKey(date: Date) {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  private money(amount: number) {
    return Math.round((amount + Number.EPSILON) * 100) / 100;
  }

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
