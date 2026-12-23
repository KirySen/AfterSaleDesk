import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { AuthenticatedUser } from '../auth/auth.types';
import { CreateCustomerNoteDto } from './dto/create-customer-note.dto';
import { ListCustomersDto } from './dto/list-customers.dto';

@Injectable()
export class CustomerCrmService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: AuthenticatedUser, filters: ListCustomersDto) {
    const keyword = filters.keyword?.trim();
    const where: Prisma.CustomerWhereInput = {
      tenantId: actor.tenantId,
      ...(keyword
        ? {
            OR: [
              { name: { contains: keyword, mode: 'insensitive' } },
              { phone: { contains: keyword, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 20;
    const [items, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        select: {
          id: true,
          name: true,
          phone: true,
          status: true,
          createdAt: true,
          _count: {
            select: { orders: true, tickets: true, followUps: true },
          },
        },
        orderBy: { createdAt: Prisma.SortOrder.desc },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.customer.count({ where }),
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

  async detail(actor: AuthenticatedUser, customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, tenantId: actor.tenantId },
      select: {
        id: true,
        name: true,
        phone: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }
    const [
      orderCount,
      ticketCount,
      afterSaleCount,
      orderAggregate,
      orders,
      tickets,
      afterSales,
      notes,
      followUps,
    ] = await Promise.all([
      this.prisma.order.count({
        where: { tenantId: actor.tenantId, customerId },
      }),
      this.prisma.ticket.count({
        where: { tenantId: actor.tenantId, customerId },
      }),
      this.prisma.afterSaleRequest.count({
        where: {
          tenantId: actor.tenantId,
          ticket: { customerId },
        },
      }),
      this.prisma.order.aggregate({
        where: { tenantId: actor.tenantId, customerId },
        _sum: { amount: true },
        _max: { placedAt: true },
      }),
      this.prisma.order.findMany({
        where: { tenantId: actor.tenantId, customerId },
        select: {
          id: true,
          orderNo: true,
          status: true,
          amount: true,
          currency: true,
          placedAt: true,
          source: true,
          logisticsSummary: true,
          items: {
            select: {
              id: true,
              sku: true,
              title: true,
              quantity: true,
              unitAmount: true,
            },
          },
        },
        orderBy: { placedAt: Prisma.SortOrder.desc },
        take: 10,
      }),
      this.prisma.ticket.findMany({
        where: { tenantId: actor.tenantId, customerId },
        select: {
          id: true,
          ticketNo: true,
          subject: true,
          status: true,
          priority: true,
          createdAt: true,
          resolvedAt: true,
          assignee: { select: { id: true, email: true } },
          order: { select: { id: true, orderNo: true } },
        },
        orderBy: { createdAt: Prisma.SortOrder.desc },
        take: 10,
      }),
      this.prisma.afterSaleRequest.findMany({
        where: { tenantId: actor.tenantId, ticket: { customerId } },
        select: {
          id: true,
          ticketId: true,
          type: true,
          status: true,
          reason: true,
          externalRef: true,
          createdAt: true,
          updatedAt: true,
          order: { select: { id: true, orderNo: true } },
          assignee: { select: { id: true, email: true } },
          ticket: { select: { id: true, ticketNo: true } },
        },
        orderBy: { createdAt: Prisma.SortOrder.desc },
        take: 10,
      }),
      this.prisma.customerNote.findMany({
        where: { tenantId: actor.tenantId, customerId },
        orderBy: { createdAt: Prisma.SortOrder.desc },
        take: 20,
      }),
      this.prisma.followUpTask.findMany({
        where: { tenantId: actor.tenantId, customerId },
        include: {
          assignee: { select: { id: true, email: true } },
          ticket: { select: { id: true, ticketNo: true, subject: true } },
          order: { select: { id: true, orderNo: true } },
        },
        orderBy: { dueAt: Prisma.SortOrder.desc },
        take: 10,
      }),
    ]);

    return {
      ...customer,
      stats: {
        orderCount,
        ticketCount,
        afterSaleCount,
        totalOrderAmount: orderAggregate._sum.amount,
        lastOrderAt: orderAggregate._max.placedAt,
      },
      orders,
      tickets,
      afterSales,
      notes,
      followUps,
    };
  }

  async addNote(
    actor: AuthenticatedUser,
    customerId: string,
    input: CreateCustomerNoteDto,
  ) {
    const content = input.content.trim();
    const existing = await this.prisma.customer.findFirst({
      where: { id: customerId, tenantId: actor.tenantId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Customer not found');
    }
    const note = await this.prisma.$transaction(async (tx) => {
      const created = await tx.customerNote.create({
        data: {
          tenantId: actor.tenantId,
          customerId,
          authorId: actor.id,
          content,
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorId: actor.id,
          actorType: 'USER',
          actorRole: actor.role,
          action: 'CUSTOMER_NOTE_ADDED',
          entityType: 'CUSTOMER',
          entityId: customerId,
          metadata: { noteId: created.id },
        },
      });
      return created;
    });
    return note;
  }
}
