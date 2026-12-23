import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  Prisma,
  TicketPriority,
  TicketStatus as PrismaTicketStatus,
} from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { TicketGateway } from '../ticket/ticket.gateway';
import { TicketSlaQueueService } from '../ticket/ticket-sla-queue.service';
import {
  assertTicketTransition,
  InvalidTicketTransitionError,
  TicketStatus,
} from '../ticket/domain/ticket-status';
import { calculateSlaDueAt } from '../ticket/domain/sla';
import { AuthenticatedCustomer } from './customer.types';
import { CloseCustomerTicketDto } from './dto/close-customer-ticket.dto';
import { CreateCustomerTicketDto } from './dto/create-customer-ticket.dto';
import { CustomerListTicketsDto } from './dto/customer-list-tickets.dto';
import { CustomerMessageDto } from './dto/customer-message.dto';

const publicMessages = {
  where: { isInternal: false },
  orderBy: { createdAt: Prisma.SortOrder.asc },
} satisfies Prisma.TicketMessageFindManyArgs;

const customerAttachments = {
  where: { isInternal: false },
  orderBy: { createdAt: Prisma.SortOrder.asc },
  select: {
    id: true,
    ticketId: true,
    originalName: true,
    mimeType: true,
    size: true,
    uploaderType: true,
    createdAt: true,
  },
} satisfies Prisma.AttachmentFindManyArgs;

const customerTicketOrder = {
  select: {
    id: true,
    orderNo: true,
    status: true,
    amount: true,
    currency: true,
    placedAt: true,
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
} satisfies Prisma.Ticket$orderArgs;

const publicAfterSales = {
  orderBy: { createdAt: Prisma.SortOrder.desc },
  select: {
    id: true,
    type: true,
    status: true,
    reason: true,
    createdAt: true,
    updatedAt: true,
    events: {
      where: { isInternal: false },
      orderBy: { createdAt: Prisma.SortOrder.asc },
      select: {
        id: true,
        actorType: true,
        fromStatus: true,
        toStatus: true,
        note: true,
        createdAt: true,
      },
    },
  },
} satisfies Prisma.Ticket$afterSalesArgs;

const customerTicketSelect = {
  id: true,
  ticketNo: true,
  subject: true,
  status: true,
  priority: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  order: customerTicketOrder,
  afterSales: publicAfterSales,
  messages: publicMessages,
  attachments: customerAttachments,
} satisfies Prisma.TicketSelect;

@Injectable()
export class CustomerTicketService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly gateway?: TicketGateway,
    @Optional() private readonly slaQueue?: TicketSlaQueueService,
  ) {}

  async list(
    customer: AuthenticatedCustomer,
    pagination: CustomerListTicketsDto,
  ) {
    const page = pagination.page ?? 1;
    const pageSize = pagination.pageSize ?? 10;
    const where: Prisma.TicketWhereInput = {
      tenantId: customer.tenantId,
      customerId: customer.id,
    };
    const [items, total] = await Promise.all([
      this.prisma.ticket.findMany({
        where,
        select: customerTicketSelect,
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

  async findOne(customer: AuthenticatedCustomer, ticketId: string) {
    const ticket = await this.prisma.ticket.findFirst({
      where: {
        id: ticketId,
        tenantId: customer.tenantId,
        customerId: customer.id,
      },
      select: customerTicketSelect,
    });
    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }
    return ticket;
  }

  async create(
    customer: AuthenticatedCustomer,
    input: CreateCustomerTicketDto,
  ) {
    const description = input.description.trim();
    const subject = input.subject.trim();
    if (!description || !subject) {
      throw new BadRequestException('Subject and description are required');
    }

    if (input.orderId) {
      const order = await this.prisma.order.findFirst({
        where: {
          id: input.orderId,
          tenantId: customer.tenantId,
          customerId: customer.id,
        },
        select: { id: true },
      });
      if (!order) {
        throw new BadRequestException(
          'Order does not belong to the authenticated customer',
        );
      }
    }

    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const ticketNo = `AS-${datePart}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const createdAt = new Date();

    const createdTicket = await this.prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.create({
        data: {
          tenantId: customer.tenantId,
          ticketNo,
          subject,
          customerId: customer.id,
          orderId: input.orderId || null,
          createdAt,
          slaDueAt: calculateSlaDueAt(TicketPriority.NORMAL, createdAt),
          messages: {
            create: {
              senderType: 'CUSTOMER',
              senderId: customer.id,
              content: description,
              isInternal: false,
            },
          },
        },
        select: customerTicketSelect,
      });
      await tx.auditLog.create({
        data: {
          tenantId: customer.tenantId,
          actorId: customer.id,
          actorType: 'CUSTOMER',
          actorRole: null,
          action: 'TICKET_CREATED',
          entityType: 'TICKET',
          entityId: ticket.id,
          metadata: {
            customerId: customer.id,
            orderId: input.orderId ?? null,
          },
        },
      });
      return ticket;
    });
    await this.slaQueue?.scheduleTicketCheck(
      customer.tenantId,
      createdTicket.id,
      calculateSlaDueAt(TicketPriority.NORMAL, createdAt),
      createdTicket.version,
    );
    return createdTicket;
  }

  async addMessage(
    customer: AuthenticatedCustomer,
    ticketId: string,
    input: CustomerMessageDto,
  ) {
    const ticket = await this.findOwnedTicket(customer, ticketId);
    if (ticket.status === PrismaTicketStatus.CLOSED) {
      throw new ConflictException('Closed tickets cannot receive messages');
    }

    const content = input.content.trim();
    if (!content) {
      throw new BadRequestException('Message content cannot be empty');
    }

    let nextStatus = ticket.status;
    if (
      ticket.status === PrismaTicketStatus.WAITING_CUSTOMER ||
      ticket.status === PrismaTicketStatus.RESOLVED
    ) {
      nextStatus = PrismaTicketStatus.IN_PROGRESS;
      this.assertTransition(ticket.status, nextStatus);
    }

    const message = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.updateMany({
        where: {
          id: ticket.id,
          tenantId: customer.tenantId,
          customerId: customer.id,
          status: ticket.status,
          version: ticket.version,
        },
        data: {
          status: nextStatus,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Ticket changed; reload and retry');
      }

      const message = await tx.ticketMessage.create({
        data: {
          ticketId: ticket.id,
          senderType: 'CUSTOMER',
          senderId: customer.id,
          content,
          isInternal: false,
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: customer.tenantId,
          actorId: customer.id,
          actorType: 'CUSTOMER',
          actorRole: null,
          action: 'CUSTOMER_MESSAGE_ADDED',
          entityType: 'TICKET',
          entityId: ticket.id,
          metadata: {
            messageId: message.id,
            fromStatus: ticket.status,
            toStatus: nextStatus,
          },
        },
      });
      return message;
    });
    await this.gateway?.publishMessage({
      tenantId: customer.tenantId,
      ticketId: ticket.id,
      message: {
        id: message.id,
        content: message.content,
        senderId: customer.id,
        senderType: 'CUSTOMER',
        isInternal: false,
        createdAt: message.createdAt,
      },
    });
    if (nextStatus !== ticket.status) {
      await this.gateway?.publishStatus({
        tenantId: customer.tenantId,
        ticketId: ticket.id,
        status: nextStatus,
        version: ticket.version + 1,
      });
    }
    if (ticket.status === PrismaTicketStatus.RESOLVED) {
      await this.slaQueue?.scheduleTicketCheck(
        customer.tenantId,
        ticket.id,
        ticket.slaDueAt,
        ticket.version + 1,
      );
    }
    return message;
  }

  async close(
    customer: AuthenticatedCustomer,
    ticketId: string,
    input: CloseCustomerTicketDto,
  ) {
    const ticket = await this.findOwnedTicket(customer, ticketId);
    if (ticket.version !== input.expectedVersion) {
      throw new ConflictException('Ticket changed; reload and retry');
    }
    if (ticket.status !== PrismaTicketStatus.RESOLVED) {
      throw new BadRequestException('Only resolved tickets can be closed');
    }
    this.assertTransition(ticket.status, PrismaTicketStatus.CLOSED);

    const closedTicket = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.updateMany({
        where: {
          id: ticket.id,
          tenantId: customer.tenantId,
          customerId: customer.id,
          status: PrismaTicketStatus.RESOLVED,
          version: input.expectedVersion,
        },
        data: {
          status: PrismaTicketStatus.CLOSED,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Ticket changed; reload and retry');
      }
      await tx.auditLog.create({
        data: {
          tenantId: customer.tenantId,
          actorId: customer.id,
          actorType: 'CUSTOMER',
          actorRole: null,
          action: 'TICKET_CLOSED_BY_CUSTOMER',
          entityType: 'TICKET',
          entityId: ticket.id,
          metadata: { from: ticket.status, to: PrismaTicketStatus.CLOSED },
        },
      });
      return tx.ticket.findFirst({
        where: {
          id: ticket.id,
          tenantId: customer.tenantId,
          customerId: customer.id,
        },
        select: {
          id: true,
          ticketNo: true,
          subject: true,
          status: true,
          version: true,
          updatedAt: true,
        },
      });
    });
    await this.gateway?.publishStatus({
      tenantId: customer.tenantId,
      ticketId: ticket.id,
      status: PrismaTicketStatus.CLOSED,
      version: input.expectedVersion + 1,
    });
    return closedTicket;
  }

  private async findOwnedTicket(customer: AuthenticatedCustomer, ticketId: string) {
    const ticket = await this.prisma.ticket.findFirst({
      where: {
        id: ticketId,
        tenantId: customer.tenantId,
        customerId: customer.id,
      },
      select: {
        id: true,
        status: true,
        version: true,
        slaDueAt: true,
      },
    });
    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }
    return ticket;
  }

  private assertTransition(
    from: PrismaTicketStatus,
    to: PrismaTicketStatus,
  ) {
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
}
