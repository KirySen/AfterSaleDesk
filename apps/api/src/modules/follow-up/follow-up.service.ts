import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FollowUpStatus, Prisma, UserRole, UserStatus } from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { TicketActor } from '../ticket/ticket.service';
import { CreateFollowUpDto } from './dto/create-follow-up.dto';
import { ListFollowUpsDto } from './dto/list-follow-ups.dto';
import { UpdateFollowUpDto } from './dto/update-follow-up.dto';

const followUpInclude = {
  customer: { select: { id: true, name: true, phone: true } },
  ticket: { select: { id: true, ticketNo: true, subject: true } },
  order: { select: { id: true, orderNo: true, status: true } },
  assignee: { select: { id: true, email: true, role: true } },
} satisfies Prisma.FollowUpTaskInclude;

@Injectable()
export class FollowUpService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: TicketActor, filters: ListFollowUpsDto) {
    const where: Prisma.FollowUpTaskWhereInput = {
      tenantId: actor.tenantId,
      ...(actor.role === UserRole.AGENT ? { assigneeId: actor.id } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.assigneeId
        ? { assigneeId: actor.role === UserRole.AGENT ? actor.id : filters.assigneeId }
        : {}),
      ...(filters.customerId ? { customerId: filters.customerId } : {}),
      ...(filters.dueBefore
        ? { dueAt: { lte: new Date(filters.dueBefore) } }
        : {}),
    };
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 20;
    const [items, total] = await Promise.all([
      this.prisma.followUpTask.findMany({
        where,
        include: followUpInclude,
        orderBy: [{ status: 'asc' }, { dueAt: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.followUpTask.count({ where }),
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

  async findOne(actor: TicketActor, followUpId: string) {
    const task = await this.prisma.followUpTask.findFirst({
      where: {
        id: followUpId,
        tenantId: actor.tenantId,
        ...(actor.role === UserRole.AGENT ? { assigneeId: actor.id } : {}),
      },
      include: followUpInclude,
    });
    if (!task) {
      throw new NotFoundException('Follow-up task not found');
    }
    return task;
  }

  async create(actor: TicketActor, input: CreateFollowUpDto) {
    if (
      actor.role === UserRole.AGENT &&
      input.assigneeId !== actor.id
    ) {
      throw new ForbiddenException(
        'Agents can only create follow-up tasks assigned to themselves',
      );
    }
    const title = input.title.trim();
    const dueAt = new Date(input.dueAt);
    if (Number.isNaN(dueAt.getTime())) {
      throw new BadRequestException('dueAt is not a valid date');
    }
    const customer = await this.prisma.customer.findFirst({
      where: { id: input.customerId, tenantId: actor.tenantId },
      select: { id: true },
    });
    if (!customer) {
      throw new BadRequestException('Customer not found in this tenant');
    }
    const assignee = await this.prisma.user.findFirst({
      where: {
        id: input.assigneeId,
        tenantId: actor.tenantId,
        status: UserStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!assignee) {
      throw new BadRequestException(
        'Assignee must be an active user in this tenant',
      );
    }
    if (input.ticketId) {
      const ticket = await this.prisma.ticket.findFirst({
        where: { id: input.ticketId, tenantId: actor.tenantId },
        select: { customerId: true },
      });
      if (!ticket) {
        throw new BadRequestException('Ticket not found in this tenant');
      }
      if (ticket.customerId !== input.customerId) {
        throw new BadRequestException('Ticket does not belong to the customer');
      }
    }
    if (input.orderId) {
      const order = await this.prisma.order.findFirst({
        where: { id: input.orderId, tenantId: actor.tenantId },
        select: { customerId: true },
      });
      if (!order) {
        throw new BadRequestException('Order not found in this tenant');
      }
      if (order.customerId !== input.customerId) {
        throw new BadRequestException('Order does not belong to the customer');
      }
    }

    const duplicate = await this.prisma.followUpTask.findFirst({
      where: {
        tenantId: actor.tenantId,
        customerId: input.customerId,
        ticketId: input.ticketId ?? null,
        orderId: input.orderId ?? null,
        title,
        status: FollowUpStatus.PENDING,
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException(
        'A pending follow-up task with the same target and title already exists',
      );
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const task = await tx.followUpTask.create({
        data: {
          tenantId: actor.tenantId,
          customerId: input.customerId,
          ticketId: input.ticketId ?? null,
          orderId: input.orderId ?? null,
          title,
          note: input.note?.trim() || null,
          assigneeId: input.assigneeId,
          dueAt,
          createdById: actor.id,
        },
        include: followUpInclude,
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorId: actor.id,
          actorType: 'USER',
          actorRole: actor.role,
          action: 'FOLLOW_UP_CREATED',
          entityType: 'FOLLOW_UP',
          entityId: task.id,
          metadata: {
            customerId: task.customerId,
            ticketId: task.ticketId,
            orderId: task.orderId,
            assigneeId: task.assigneeId,
            dueAt: task.dueAt.toISOString(),
          },
        },
      });
      return task;
    });
    return created;
  }

  async update(
    actor: TicketActor,
    followUpId: string,
    input: UpdateFollowUpDto,
  ) {
    const existing = await this.prisma.followUpTask.findFirst({
      where: { id: followUpId, tenantId: actor.tenantId },
    });
    if (!existing) {
      throw new NotFoundException('Follow-up task not found');
    }
    if (actor.role === UserRole.AGENT && existing.assigneeId !== actor.id) {
      throw new ForbiddenException(
        'Agents can only update their own follow-up tasks',
      );
    }
    if (!input.status) {
      throw new BadRequestException('status is required');
    }
    if (
      input.status !== FollowUpStatus.COMPLETED &&
      input.status !== FollowUpStatus.CANCELLED
    ) {
      throw new BadRequestException(
        'Follow-up tasks can only be completed or cancelled',
      );
    }
    if (existing.status !== FollowUpStatus.PENDING) {
      throw new ConflictException(
        'Only pending follow-up tasks can be completed or cancelled',
      );
    }
    const result = input.result?.trim() || null;
    if (input.status === FollowUpStatus.COMPLETED && !result) {
      throw new BadRequestException('result is required to complete a task');
    }
    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const task = await tx.followUpTask.update({
        where: { id: existing.id },
        data: {
          status: input.status,
          result,
          completedAt: now,
        },
        include: followUpInclude,
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorId: actor.id,
          actorType: 'USER',
          actorRole: actor.role,
          action:
            input.status === FollowUpStatus.COMPLETED
              ? 'FOLLOW_UP_COMPLETED'
              : 'FOLLOW_UP_CANCELLED',
          entityType: 'FOLLOW_UP',
          entityId: existing.id,
          metadata: {
            customerId: existing.customerId,
            ticketId: existing.ticketId,
            orderId: existing.orderId,
          },
        },
      });
      return task;
    });
    return updated;
  }
}
