import { ForbiddenException, Injectable } from '@nestjs/common';
import { UserRole, UserStatus } from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { TicketActor } from '../ticket/ticket.service';

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  async listAgents(actor: TicketActor) {
    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Only administrators can list agents');
    }

    return this.prisma.user.findMany({
      where: {
        tenantId: actor.tenantId,
        role: UserRole.AGENT,
        status: UserStatus.ACTIVE,
      },
      select: {
        id: true,
        email: true,
        role: true,
      },
      orderBy: { email: 'asc' },
    });
  }
}
