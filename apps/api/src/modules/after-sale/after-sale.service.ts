import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AfterSaleStatus,
  Prisma,
  TicketStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { TicketActor } from '../ticket/ticket.service';
import {
  assertAfterSaleTransition,
  InvalidAfterSaleTransitionError,
} from './domain/after-sale-status';
import { CreateAfterSaleDto } from './dto/create-after-sale.dto';
import { UpdateAfterSaleDto } from './dto/update-after-sale.dto';

const afterSaleDetailInclude = {
  order: { select: { id: true, orderNo: true, status: true } },
  ticket: { select: { id: true, ticketNo: true, subject: true } },
  assignee: { select: { id: true, email: true } },
  events: {
    orderBy: { createdAt: Prisma.SortOrder.asc },
    select: {
      id: true,
      actorId: true,
      actorType: true,
      actorRole: true,
      fromStatus: true,
      toStatus: true,
      note: true,
      isInternal: true,
      createdAt: true,
    },
  },
} satisfies Prisma.AfterSaleRequestInclude;

@Injectable()
export class AfterSaleService {
  constructor(private readonly prisma: PrismaService) {}

  async listByTicket(actor: TicketActor, ticketId: string) {
    const ticket = await this.prisma.ticket.findFirst({
      where: this.ticketAccessWhere(actor, ticketId),
      select: { id: true },
    });
    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }
    return this.prisma.afterSaleRequest.findMany({
      where: { tenantId: actor.tenantId, ticketId: ticket.id },
      include: afterSaleDetailInclude,
      orderBy: { createdAt: Prisma.SortOrder.desc },
    });
  }

  async findOne(actor: TicketActor, afterSaleId: string) {
    const afterSale = await this.prisma.afterSaleRequest.findFirst({
      where: { id: afterSaleId, tenantId: actor.tenantId },
      include: afterSaleDetailInclude,
    });
    if (!afterSale) {
      throw new NotFoundException('After-sale request not found');
    }
    return afterSale;
  }

  async create(
    actor: TicketActor,
    ticketId: string,
    input: CreateAfterSaleDto,
  ) {
    const ticket = await this.findTicketForMutation(actor, ticketId);
    this.assertActorCanManage(ticket, actor);
    if (ticket.status === TicketStatus.CLOSED) {
      throw new ConflictException(
        'Closed tickets cannot receive new after-sale requests',
      );
    }
    const reason = input.reason.trim();
    if (!reason) {
      throw new BadRequestException('After-sale reason is required');
    }
    const orderId = input.orderId ?? ticket.orderId ?? null;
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
    if (input.assigneeId) {
      await this.assertActiveAssignee(actor.tenantId, input.assigneeId);
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const afterSale = await tx.afterSaleRequest.create({
        data: {
          tenantId: actor.tenantId,
          ticketId: ticket.id,
          orderId,
          type: input.type,
          reason,
          assigneeId: input.assigneeId ?? null,
          createdById: actor.id,
          events: {
            create: {
              actorId: actor.id,
              actorType: 'USER',
              actorRole: actor.role,
              toStatus: AfterSaleStatus.PENDING_REVIEW,
              note: '创建售后处理记录',
              isInternal: true,
            },
          },
        },
        select: { id: true, status: true, type: true },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorId: actor.id,
          actorType: 'USER',
          actorRole: actor.role,
          action: 'AFTER_SALE_CREATED',
          entityType: 'AFTER_SALE',
          entityId: afterSale.id,
          metadata: {
            ticketId: ticket.id,
            orderId,
            type: afterSale.type,
            status: afterSale.status,
          },
        },
      });
      return afterSale;
    });
    return this.findOne(actor, created.id);
  }

  async update(
    actor: TicketActor,
    afterSaleId: string,
    input: UpdateAfterSaleDto,
  ) {
    const existing = await this.prisma.afterSaleRequest.findFirst({
      where: { id: afterSaleId, tenantId: actor.tenantId },
      include: {
        ticket: {
          select: { id: true, status: true, assigneeId: true },
        },
      },
    });
    if (!existing) {
      throw new NotFoundException('After-sale request not found');
    }
    this.assertCanUpdate(existing, actor);
    await this.assertActiveAssigneeIfProvided(actor.tenantId, input.assigneeId);

    const nextStatus = input.status ?? existing.status;
    const statusChanged = nextStatus !== existing.status;
    if (statusChanged) {
      this.assertTransition(existing.status, nextStatus);
    }
    const note = input.note === undefined ? undefined : input.note.trim();
    const nextExternalRef =
      input.externalRef === undefined
        ? existing.externalRef
        : input.externalRef.trim() || null;
    const nextAssigneeId = input.assigneeId ?? existing.assigneeId;
    const externalRefChanged = nextExternalRef !== existing.externalRef;
    const assigneeChanged = nextAssigneeId !== existing.assigneeId;
    const hasChange =
      statusChanged ||
      externalRefChanged ||
      assigneeChanged ||
      (note !== undefined && note.length > 0);
    if (!hasChange) {
      throw new BadRequestException('No after-sale updates were provided');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.afterSaleRequest.update({
        where: { id: existing.id },
        data: {
          ...(statusChanged ? { status: nextStatus } : {}),
          ...(input.assigneeId !== undefined
            ? { assigneeId: nextAssigneeId }
            : {}),
          ...(input.externalRef !== undefined
            ? { externalRef: nextExternalRef }
            : {}),
        },
      });
      await tx.afterSaleEvent.create({
        data: {
          tenantId: actor.tenantId,
          afterSaleId: existing.id,
          actorId: actor.id,
          actorType: 'USER',
          actorRole: actor.role,
          ...(statusChanged
            ? { fromStatus: existing.status, toStatus: nextStatus }
            : {}),
          ...(note ? { note } : {}),
          isInternal: input.isInternal ?? true,
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorId: actor.id,
          actorType: 'USER',
          actorRole: actor.role,
          action: statusChanged
            ? 'AFTER_SALE_STATUS_CHANGED'
            : 'AFTER_SALE_UPDATED',
          entityType: 'AFTER_SALE',
          entityId: existing.id,
          metadata: {
            ticketId: existing.ticketId,
            ...(statusChanged
              ? { from: existing.status, to: nextStatus }
              : {}),
            ...(externalRefChanged
              ? { externalRefSet: nextExternalRef !== null }
              : {}),
            ...(assigneeChanged ? { assigneeId: nextAssigneeId } : {}),
            noteAdded: Boolean(note),
          },
        },
      });
    });
    return this.findOne(actor, existing.id);
  }

  private ticketAccessWhere(
    actor: TicketActor,
    ticketId: string,
  ): Prisma.TicketWhereInput {
    return {
      id: ticketId,
      tenantId: actor.tenantId,
      ...(actor.role === UserRole.AGENT
        ? {
            OR: [
              { assigneeId: actor.id },
              { status: TicketStatus.OPEN },
            ],
          }
        : {}),
    };
  }

  private async findTicketForMutation(actor: TicketActor, ticketId: string) {
    const ticket = await this.prisma.ticket.findFirst({
      where: this.ticketAccessWhere(actor, ticketId),
      select: {
        id: true,
        status: true,
        customerId: true,
        assigneeId: true,
        orderId: true,
      },
    });
    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }
    return ticket;
  }

  private assertActorCanManage(
    ticket: { assigneeId: string | null },
    actor: TicketActor,
  ) {
    if (actor.role === UserRole.AGENT && ticket.assigneeId !== actor.id) {
      throw new ForbiddenException('Claim the ticket before modifying it');
    }
  }

  private assertCanUpdate(
    afterSale: {
      assigneeId: string | null;
      ticket: { assigneeId: string | null };
    },
    actor: TicketActor,
  ) {
    if (actor.role === UserRole.ADMIN) return;
    if (
      afterSale.ticket.assigneeId !== actor.id &&
      afterSale.assigneeId !== actor.id
    ) {
      throw new ForbiddenException(
        'Only administrators or the assigned employee can update this request',
      );
    }
  }

  private async assertActiveAssigneeIfProvided(
    tenantId: string,
    assigneeId: string | undefined,
  ) {
    if (assigneeId !== undefined) {
      await this.assertActiveAssignee(tenantId, assigneeId);
    }
  }

  private async assertActiveAssignee(tenantId: string, assigneeId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: assigneeId, tenantId, status: UserStatus.ACTIVE },
      select: { id: true },
    });
    if (!user) {
      throw new BadRequestException(
        'Assignee must be an active user in this tenant',
      );
    }
  }

  private assertTransition(from: AfterSaleStatus, to: AfterSaleStatus) {
    try {
      assertAfterSaleTransition(from, to);
    } catch (error) {
      if (error instanceof InvalidAfterSaleTransitionError) {
        throw new BadRequestException({
          code: error.code,
          message: error.message,
        });
      }
      throw error;
    }
  }
}
