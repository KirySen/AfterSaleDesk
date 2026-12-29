import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { AuthenticatedCustomer } from '../customer/customer.types';
import { TicketActor } from '../ticket/ticket.service';
import { ListOrdersDto } from './dto/list-orders.dto';
import { CustomerListOrdersDto } from './dto/customer-list-orders.dto';

const orderListInclude = {
  customer: { select: { id: true, name: true, phone: true } },
  items: {
    select: {
      id: true,
      sku: true,
      title: true,
      quantity: true,
      unitAmount: true,
    },
  },
  _count: { select: { tickets: true, afterSales: true } },
} satisfies Prisma.OrderInclude;

export const customerOrderSelect = {
  id: true,
  orderNo: true,
  status: true,
  amount: true,
  subtotalAmount: true,
  shippingFee: true,
  currency: true,
  source: true,
  placedAt: true,
  stockReservationExpiresAt: true,
  logisticsSummary: true,
  shippingName: true,
  shippingPhone: true,
  shippingAddress: true,
  shippingCarrier: true,
  shippingTrackingNo: true,
  shippedAt: true,
  completedAt: true,
  payments: {
    select: {
      id: true,
      orderId: true,
      provider: true,
      status: true,
      amount: true,
      currency: true,
      failureReason: true,
      paidAt: true,
      refundedAt: true,
      createdAt: true,
    },
    orderBy: { createdAt: Prisma.SortOrder.desc },
  },
  items: {
    select: {
      id: true,
      sku: true,
      title: true,
      quantity: true,
      unitAmount: true,
    },
  },
  tickets: {
    select: {
      id: true,
      ticketNo: true,
      subject: true,
      status: true,
      createdAt: true,
    },
    orderBy: { createdAt: Prisma.SortOrder.desc },
  },
} satisfies Prisma.OrderSelect;

@Injectable()
export class OrderService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: TicketActor, filters: ListOrdersDto) {
    const keyword = filters.keyword?.trim();
    const where: Prisma.OrderWhereInput = {
      tenantId: actor.tenantId,
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.source ? { source: filters.source } : {}),
      ...(filters.customerId ? { customerId: filters.customerId } : {}),
      ...(filters.placedFrom || filters.placedTo
        ? {
            placedAt: {
              ...(filters.placedFrom
                ? { gte: new Date(filters.placedFrom) }
                : {}),
              ...(filters.placedTo ? { lte: new Date(filters.placedTo) } : {}),
            },
          }
        : {}),
      ...(keyword
        ? {
            OR: [
              { orderNo: { contains: keyword, mode: 'insensitive' } },
              {
                externalOrderId: { contains: keyword, mode: 'insensitive' },
              },
              { customerName: { contains: keyword, mode: 'insensitive' } },
              { customerPhone: { contains: keyword, mode: 'insensitive' } },
              {
                customer: {
                  is: {
                    OR: [
                      { name: { contains: keyword, mode: 'insensitive' } },
                      { phone: { contains: keyword, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 20;
    const [items, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: orderListInclude,
        orderBy: [{ placedAt: Prisma.SortOrder.desc }, { createdAt: Prisma.SortOrder.desc }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.order.count({ where }),
    ]);
    return {
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async findOne(actor: TicketActor, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId: actor.tenantId },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        items: {
          orderBy: { id: Prisma.SortOrder.asc },
        },
        tickets: {
          select: {
            id: true,
            ticketNo: true,
            subject: true,
            status: true,
            priority: true,
            createdAt: true,
            assignee: { select: { id: true, email: true } },
          },
          orderBy: { createdAt: Prisma.SortOrder.desc },
        },
        afterSales: {
          select: {
            id: true,
            ticketId: true,
            type: true,
            status: true,
            reason: true,
            externalRef: true,
            createdAt: true,
            updatedAt: true,
            assignee: { select: { id: true, email: true } },
          },
          orderBy: { createdAt: Prisma.SortOrder.desc },
        },
        payments: {
          select: {
            id: true,
            orderId: true,
            provider: true,
            status: true,
            amount: true,
            currency: true,
            failureReason: true,
            paidAt: true,
            refundedAt: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { createdAt: Prisma.SortOrder.desc },
        },
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return {
      ...order,
      source: order.source,
    };
  }

  async listForCustomer(
    customer: AuthenticatedCustomer,
    pagination: CustomerListOrdersDto,
  ) {
    const page = pagination.page ?? 1;
    const pageSize = pagination.pageSize ?? 10;
    const where: Prisma.OrderWhereInput = {
      tenantId: customer.tenantId,
      customerId: customer.id,
    };
    const [items, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        select: customerOrderSelect,
        orderBy: [{ placedAt: Prisma.SortOrder.desc }, { createdAt: Prisma.SortOrder.desc }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.order.count({ where }),
    ]);
    return {
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async findOneForCustomer(customer: AuthenticatedCustomer, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        tenantId: customer.tenantId,
        customerId: customer.id,
      },
      select: customerOrderSelect,
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }
}
