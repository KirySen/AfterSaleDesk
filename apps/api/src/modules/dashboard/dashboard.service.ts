import { Injectable } from '@nestjs/common';
import {
  Prisma,
  TicketPriority,
  TicketStatus,
} from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { TicketActor } from '../ticket/ticket.service';
import { summarizeSla } from '../ticket/domain/sla';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(actor: TicketActor) {
    const tickets = await this.prisma.ticket.findMany({
      where: { tenantId: actor.tenantId },
      select: {
        status: true,
        priority: true,
        createdAt: true,
        slaDueAt: true,
        firstResponseAt: true,
        resolvedAt: true,
      },
    });

    const byStatus = Object.fromEntries(
      Object.values(TicketStatus).map((status) => [status, 0]),
    ) as Record<TicketStatus, number>;
    const byPriority = Object.fromEntries(
      Object.values(TicketPriority).map((priority) => [priority, 0]),
    ) as Record<TicketPriority, number>;
    for (const ticket of tickets) {
      byStatus[ticket.status] += 1;
      byPriority[ticket.priority] += 1;
    }

    return {
      total: tickets.length,
      byStatus,
      byPriority,
      sla: summarizeSla(tickets),
    };
  }
}
