import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  Prisma,
  TicketStatus as PrismaTicketStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { TicketGateway } from './ticket.gateway';
import { TicketSlaQueueService } from './ticket-sla-queue.service';
import {
  assertTicketTransition,
  InvalidTicketTransitionError,
  TicketStatus,
} from './domain/ticket-status';
import { randomUUID } from 'node:crypto';
import { calculateSlaDueAt } from './domain/sla';
import { AssignTicketDto } from './dto/assign-ticket.dto';
import { ChangeTicketStatusDto } from './dto/change-ticket-status.dto';
import { CreateEmployeeTicketDto } from './dto/create-employee-ticket.dto';
import { CreateTicketMessageDto } from './dto/create-ticket-message.dto';
import { ListTicketsDto } from './dto/list-tickets.dto';
import { SetTicketOrderDto } from './dto/set-ticket-order.dto';

export interface TicketActor {
  id: string;
  tenantId: string;
  role: UserRole;
}

const ticketDetails = {
  customer: {
    select: { id: true, name: true, phone: true },
  },
  order: {
    include: { items: { orderBy: { id: Prisma.SortOrder.asc } } },
  },
  assignee: {
    select: { id: true, email: true, role: true },
  },
  messages: {
    orderBy: { createdAt: Prisma.SortOrder.asc },
  },
  attachments: {
    select: {
      id: true,
      originalName: true,
      mimeType: true,
      size: true,
      isInternal: true,
      uploaderType: true,
      uploaderId: true,
      createdAt: true,
    },
    orderBy: { createdAt: Prisma.SortOrder.asc },
  },
  afterSales: {
    orderBy: { createdAt: Prisma.SortOrder.desc },
    include: {
      order: { select: { id: true, orderNo: true, status: true } },
      assignee: { select: { id: true, email: true } },
      events: { orderBy: { createdAt: Prisma.SortOrder.asc } },
    },
  },
} satisfies Prisma.TicketInclude;

@Injectable()
export class TicketService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly gateway?: TicketGateway,
    @Optional() private readonly slaQueue?: TicketSlaQueueService,
  ) {}

  async list(actor: TicketActor, filters: ListTicketsDto) {
    const where: Prisma.TicketWhereInput = {
      tenantId: actor.tenantId,
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.priority ? { priority: filters.priority } : {}),
      ...(filters.assigneeId ? { assigneeId: filters.assigneeId } : {}),
      ...(filters.createdAtFrom || filters.createdAtTo
        ? {
            createdAt: {
              ...(filters.createdAtFrom
                ? { gte: new Date(filters.createdAtFrom) }
                : {}),
              ...(filters.createdAtTo
                ? { lte: new Date(filters.createdAtTo) }
                : {}),
            },
          }
        : {}),
      ...(actor.role === UserRole.AGENT
        ? {
            OR: [{ assigneeId: actor.id }, { status: PrismaTicketStatus.OPEN }],
          }
        : {}),
    };
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 20;
    const [items, total] = await Promise.all([
      this.prisma.ticket.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true } },
          assignee: { select: { id: true, email: true } },
        },
        orderBy: { createdAt: Prisma.SortOrder.desc },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.ticket.count({ where }),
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

  async findOne(actor: TicketActor, ticketId: string) {
    const ticket = await this.prisma.ticket.findFirst({
      where: this.ticketAccessWhere(actor, ticketId),
      include: ticketDetails,
    });
    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }
    return ticket;
  }

  async create(actor: TicketActor, input: CreateEmployeeTicketDto) {
    const subject = input.subject.trim();
    const description = input.description.trim();
    if (!subject || !description) {
      throw new BadRequestException('Subject and description are required');
    }
    let customerId = input.customerId ?? null;
    const orderId = input.orderId ?? null;
    if (orderId) {
      const order = await this.prisma.order.findFirst({
        where: { id: orderId, tenantId: actor.tenantId },
        select: { id: true, customerId: true },
      });
      if (!order) {
        throw new BadRequestException('Order not found in this tenant');
      }
      if (order.customerId && customerId && order.customerId !== customerId) {
        throw new BadRequestException(
          'Order does not belong to the specified customer',
        );
      }
      customerId = customerId ?? order.customerId;
      if (!customerId) {
        throw new BadRequestException(
          'Order is not linked to a customer account; provide customerId',
        );
      }
    } else if (customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: customerId, tenantId: actor.tenantId },
        select: { id: true },
      });
      if (!customer) {
        throw new BadRequestException('Customer not found in this tenant');
      }
    } else {
      throw new BadRequestException('customerId or orderId is required');
    }
    if (orderId && input.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: customerId, tenantId: actor.tenantId },
        select: { id: true },
      });
      if (!customer) {
        throw new BadRequestException('Customer not found in this tenant');
      }
    }

    const priority = input.priority ?? 'NORMAL';
    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const ticketNo = `AS-${datePart}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const createdAt = new Date();
    const slaDueAt = calculateSlaDueAt(priority, createdAt);
    const createdTicket = await this.prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.create({
        data: {
          tenantId: actor.tenantId,
          ticketNo,
          subject,
          customerId: customerId as string,
          orderId,
          priority,
          createdAt,
          slaDueAt,
          messages: {
            create: {
              senderType: 'USER',
              senderId: actor.id,
              content: description,
              isInternal: false,
            },
          },
        },
        include: ticketDetails,
      });
      await this.writeAudit(tx, actor, 'TICKET_CREATED', ticket.id, {
        customerId: customerId as string,
        orderId,
        createdByStaff: true,
      });
      return ticket;
    });
    await this.slaQueue?.scheduleTicketCheck(
      actor.tenantId,
      createdTicket.id,
      slaDueAt,
      createdTicket.version,
    );
    return createdTicket;
  }

  async setOrder(
    actor: TicketActor,
    ticketId: string,
    input: SetTicketOrderDto,
  ) {
    const ticket = await this.findForMutation(actor, ticketId);
    this.assertActorCanManage(ticket, actor);
    if (ticket.status === PrismaTicketStatus.CLOSED) {
      throw new ConflictException('Closed tickets cannot change order link');
    }
    const orderId = input.orderId ?? null;
    if (orderId) {
      const order = await this.prisma.order.findFirst({
        where: { id: orderId, tenantId: actor.tenantId },
        select: { id: true, customerId: true },
      });
      if (!order) {
        throw new BadRequestException('Order not found in this tenant');
      }
      if (order.customerId !== ticket.customerId) {
        throw new BadRequestException(
          'Order does not belong to the ticket customer',
        );
      }
    }
    const updatedTicket = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.updateMany({
        where: {
          id: ticket.id,
          tenantId: actor.tenantId,
          status: ticket.status,
          version: ticket.version,
        },
        data: { orderId, version: { increment: 1 } },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Ticket changed; reload and retry');
      }
      await this.writeAudit(
        tx,
        actor,
        orderId ? 'TICKET_ORDER_LINKED' : 'TICKET_ORDER_UNLINKED',
        ticket.id,
        { fromOrderId: ticket.orderId, toOrderId: orderId },
      );
      return tx.ticket.findFirst({
        where: { id: ticket.id, tenantId: actor.tenantId },
        include: ticketDetails,
      });
    });
    return updatedTicket;
  }

  async timeline(actor: TicketActor, ticketId: string) {
    const ticket = await this.findForMutation(actor, ticketId);
    const [messages, auditLogs] = await Promise.all([
      this.prisma.ticketMessage.findMany({
        where: { ticketId: ticket.id },
        orderBy: { createdAt: Prisma.SortOrder.asc },
      }),
      this.prisma.auditLog.findMany({
        where: {
          tenantId: actor.tenantId,
          entityType: 'TICKET',
          entityId: ticket.id,
          action: {
            notIn: ['TICKET_MESSAGE_ADDED', 'CUSTOMER_MESSAGE_ADDED'],
          },
        },
        orderBy: { createdAt: Prisma.SortOrder.asc },
      }),
    ]);

    const userIds = new Set<string>();
    const customerIds = new Set<string>();
    for (const message of messages) {
      (message.senderType === 'USER' ? userIds : customerIds).add(
        message.senderId,
      );
    }
    for (const event of auditLogs) {
      (event.actorType === 'USER' ? userIds : customerIds).add(event.actorId);
    }
    const [users, customers] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: [...userIds] }, tenantId: actor.tenantId },
        select: { id: true, email: true },
      }),
      this.prisma.customer.findMany({
        where: { id: { in: [...customerIds] }, tenantId: actor.tenantId },
        select: { id: true, name: true, phone: true },
      }),
    ]);
    const userNames = new Map(users.map((user) => [user.id, user.email]));
    const customerNames = new Map(
      customers.map((customer) => [
        customer.id,
        customer.name || customer.phone || '消费者',
      ]),
    );

    return [
      ...messages.map((message) => ({
        id: message.id,
        type: 'MESSAGE' as const,
        actorType: message.senderType,
        actorId: message.senderId,
        actorName:
          message.senderType === 'USER'
            ? (userNames.get(message.senderId) ?? '员工')
            : (customerNames.get(message.senderId) ?? '消费者'),
        content: message.content,
        isInternal: message.isInternal,
        createdAt: message.createdAt,
      })),
      ...auditLogs.map((event) => ({
        id: event.id,
        type: 'AUDIT' as const,
        actorType: event.actorType,
        actorRole: event.actorRole,
        actorId: event.actorId,
        actorName:
          event.actorType === 'USER'
            ? (userNames.get(event.actorId) ?? '员工')
            : (customerNames.get(event.actorId) ?? event.actorType),
        action: event.action,
        metadata: event.metadata,
        createdAt: event.createdAt,
      })),
    ].sort((left, right) => {
      const byTime = left.createdAt.getTime() - right.createdAt.getTime();
      if (byTime !== 0) return byTime;
      const leftOrder =
        left.type === 'AUDIT' && left.action === 'TICKET_CREATED'
          ? 0
          : left.type === 'AUDIT'
            ? 1
            : 2;
      const rightOrder =
        right.type === 'AUDIT' && right.action === 'TICKET_CREATED'
          ? 0
          : right.type === 'AUDIT'
            ? 1
            : 2;
      return leftOrder - rightOrder;
    });
  }

  async assign(
    actor: TicketActor,
    ticketId: string,
    input: AssignTicketDto,
  ) {
    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Only administrators can assign tickets');
    }

    return this.assignToUser(actor, ticketId, input.assigneeId, input.expectedVersion);
  }

  private async assignToUser(
    actor: TicketActor,
    ticketId: string,
    assigneeId: string,
    expectedVersion: number,
  ) {
    const ticket = await this.findForMutation(actor, ticketId);
    this.assertVersion(ticket.version, expectedVersion);
    this.assertTransition(ticket.status, TicketStatus.ASSIGNED);

    const assignee = await this.prisma.user.findFirst({
      where: {
        id: assigneeId,
        tenantId: actor.tenantId,
        status: UserStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!assignee) {
      throw new BadRequestException('Assignee must be an active user in this tenant');
    }

    const assignedTicket = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.updateMany({
        where: {
          id: ticket.id,
          tenantId: actor.tenantId,
          status: PrismaTicketStatus.OPEN,
          version: expectedVersion,
        },
        data: {
          status: PrismaTicketStatus.ASSIGNED,
          assigneeId: assignee.id,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Ticket changed; reload and retry');
      }

      await this.writeAudit(tx, actor, 'TICKET_ASSIGNED', ticket.id, {
        assigneeId: assignee.id,
      });
      return tx.ticket.findFirst({
        where: { id: ticket.id, tenantId: actor.tenantId },
        include: ticketDetails,
      });
    });
    await this.gateway?.publishAssignment({
      tenantId: actor.tenantId,
      ticketId: ticket.id,
      assigneeId: assignee.id,
      version: expectedVersion + 1,
    });
    await this.gateway?.publishStatus({
      tenantId: actor.tenantId,
      ticketId: ticket.id,
      status: PrismaTicketStatus.ASSIGNED,
      version: expectedVersion + 1,
    });
    return assignedTicket;
  }

  async claim(actor: TicketActor, ticketId: string, expectedVersion: number) {
    if (actor.role !== UserRole.AGENT) {
      throw new ForbiddenException('Only agents can claim tickets');
    }
    return this.assignToUser(actor, ticketId, actor.id, expectedVersion);
  }

  async changeStatus(
    actor: TicketActor,
    ticketId: string,
    input: ChangeTicketStatusDto,
  ) {
    const ticket = await this.findForMutation(actor, ticketId);
    this.assertActorCanManage(ticket, actor);
    this.assertEmployeeStatusChange(ticket, actor, input.status);
    this.assertVersion(ticket.version, input.expectedVersion);
    this.assertTransition(ticket.status, input.status);

    const updatedTicket = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.updateMany({
        where: {
          id: ticket.id,
          tenantId: actor.tenantId,
          status: ticket.status,
          version: input.expectedVersion,
        },
        data: {
          status: input.status,
          version: { increment: 1 },
          ...(input.status === PrismaTicketStatus.RESOLVED &&
          ticket.resolvedAt === null
            ? { resolvedAt: new Date() }
            : {}),
          ...(input.status === PrismaTicketStatus.OPEN
            ? { assigneeId: null }
            : {}),
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Ticket changed; reload and retry');
      }

      await this.writeAudit(tx, actor, 'TICKET_STATUS_CHANGED', ticket.id, {
        from: ticket.status,
        to: input.status,
      });
      return tx.ticket.findFirst({
        where: { id: ticket.id, tenantId: actor.tenantId },
        include: ticketDetails,
      });
    });
    await this.gateway?.publishStatus({
      tenantId: actor.tenantId,
      ticketId: ticket.id,
      status: input.status,
      version: input.expectedVersion + 1,
    });
    if (input.status === PrismaTicketStatus.OPEN) {
      await this.slaQueue?.scheduleTicketCheck(
        actor.tenantId,
        ticket.id,
        ticket.slaDueAt,
        input.expectedVersion + 1,
      );
    }
    return updatedTicket;
  }

  async addMessage(
    actor: TicketActor,
    ticketId: string,
    input: CreateTicketMessageDto,
  ) {
    const ticket = await this.findForMutation(actor, ticketId);
    this.assertActorCanManage(ticket, actor);
    if (ticket.status === PrismaTicketStatus.CLOSED) {
      throw new ConflictException('Closed tickets cannot receive messages');
    }
    const content = input.content.trim();
    if (!content) {
      throw new BadRequestException('Message content cannot be empty');
    }

    const message = await this.prisma.$transaction(async (tx) => {
      const reserved = await tx.ticket.updateMany({
        where: {
          id: ticket.id,
          tenantId: actor.tenantId,
          status: ticket.status,
          version: ticket.version,
        },
        data: {
          version: { increment: 1 },
          ...(!input.isInternal && ticket.firstResponseAt === null
            ? { firstResponseAt: new Date() }
            : {}),
        },
      });
      if (reserved.count !== 1) {
        throw new ConflictException('Ticket changed; reload and retry');
      }

      const message = await tx.ticketMessage.create({
        data: {
          ticketId: ticket.id,
          senderType: 'USER',
          senderId: actor.id,
          content,
          isInternal: input.isInternal ?? false,
        },
      });
      await this.writeAudit(tx, actor, 'TICKET_MESSAGE_ADDED', ticket.id, {
        messageId: message.id,
        isInternal: message.isInternal,
      });
      return message;
    });
    await this.gateway?.publishMessage({
      tenantId: actor.tenantId,
      ticketId: ticket.id,
      message: {
        id: message.id,
        content: message.content,
        senderId: actor.id,
        senderType: 'USER',
        isInternal: message.isInternal,
        createdAt: message.createdAt,
      },
    });
    return message;
  }

  private async findForMutation(actor: TicketActor, ticketId: string) {
    const ticket = await this.prisma.ticket.findFirst({
      where: this.ticketAccessWhere(actor, ticketId),
      select: {
        id: true,
        tenantId: true,
        status: true,
        version: true,
        assigneeId: true,
        customerId: true,
        orderId: true,
        firstResponseAt: true,
        resolvedAt: true,
        slaDueAt: true,
      },
    });
    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }
    return ticket;
  }

  private ticketAccessWhere(
    actor: TicketActor,
    ticketId: string,
  ): Prisma.TicketWhereInput {
    return {
      id: ticketId,
      tenantId: actor.tenantId,
      ...(actor.role === UserRole.AGENT
        ? { OR: [{ assigneeId: actor.id }, { status: PrismaTicketStatus.OPEN }] }
        : {}),
    };
  }

  private assertActorCanManage(
    ticket: { assigneeId: string | null },
    actor: TicketActor,
  ) {
    if (actor.role === UserRole.AGENT && ticket.assigneeId !== actor.id) {
      throw new ForbiddenException('Claim the ticket before modifying it');
    }
  }

  private assertEmployeeStatusChange(
    ticket: { status: PrismaTicketStatus },
    actor: TicketActor,
    nextStatus: PrismaTicketStatus,
  ) {
    if (nextStatus === PrismaTicketStatus.ASSIGNED) {
      throw new BadRequestException(
        'Use the assign or claim action to assign a ticket',
      );
    }
    if (
      nextStatus === PrismaTicketStatus.OPEN &&
      actor.role !== UserRole.ADMIN
    ) {
      throw new ForbiddenException(
        'Only administrators can return a ticket to the queue',
      );
    }
    if (
      (ticket.status === PrismaTicketStatus.WAITING_CUSTOMER &&
        nextStatus === PrismaTicketStatus.IN_PROGRESS) ||
      (ticket.status === PrismaTicketStatus.RESOLVED &&
        (nextStatus === PrismaTicketStatus.IN_PROGRESS ||
          nextStatus === PrismaTicketStatus.CLOSED))
    ) {
      throw new ForbiddenException(
        'This transition must be initiated by the customer',
      );
    }
  }

  private assertVersion(actual: number, expected: number) {
    if (actual !== expected) {
      throw new ConflictException('Ticket changed; reload and retry');
    }
  }

  private assertTransition(from: PrismaTicketStatus, to: PrismaTicketStatus) {
    try {
      assertTicketTransition(from as TicketStatus, to as TicketStatus);
    } catch (error) {
      if (error instanceof InvalidTicketTransitionError) {
        throw new BadRequestException({
          code: error.code,
          message: error.message,
        });
      }
      throw error;
    }
  }

  private async writeAudit(
    tx: Prisma.TransactionClient,
    actor: TicketActor,
    action: string,
    ticketId: string,
    metadata: Prisma.InputJsonObject,
  ) {
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorId: actor.id,
        actorType: 'USER',
        actorRole: actor.role,
        action,
        entityType: 'TICKET',
        entityId: ticketId,
        metadata,
      },
    });
  }
}
