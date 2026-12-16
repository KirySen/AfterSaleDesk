import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import {
  CustomerStatus,
  Prisma,
  TenantStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../../common/database/prisma.service';
import { AccessTokenPayload } from '../auth/auth.types';
import { CustomerTokenPayload } from '../customer/customer.types';

type TicketPrincipal =
  | {
      kind: 'EMPLOYEE';
      id: string;
      tenantId: string;
      role: UserRole;
    }
  | {
      kind: 'CUSTOMER';
      id: string;
      tenantId: string;
    };

interface TicketSocket extends Socket {
  data: {
    principal?: TicketPrincipal;
    expirationTimer?: NodeJS.Timeout;
    authPromise?: Promise<boolean>;
  };
}

@WebSocketGateway({
  namespace: '/tickets',
})
export class TicketGateway
  implements OnGatewayConnection<TicketSocket>, OnGatewayDisconnect<TicketSocket>
{
  private readonly logger = new Logger(TicketGateway.name);

  @WebSocketServer()
  private server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  handleConnection(client: TicketSocket) {
    client.data.authPromise = this.authenticate(client).catch(() => {
      client.disconnect(true);
      return false;
    });
  }

  private async authenticate(client: TicketSocket): Promise<boolean> {
    const bearer = client.handshake.headers.authorization;
    const token =
      typeof client.handshake.auth?.token === 'string'
        ? client.handshake.auth.token
        : typeof bearer === 'string' && /^Bearer\s+/i.test(bearer)
          ? bearer.replace(/^Bearer\s+/i, '')
          : '';
    if (!token) return false;

    try {
      const payload =
        await this.jwtService.verifyAsync<Record<string, unknown>>(token);
      if (typeof payload.exp === 'number') {
        const delay = Math.min(
          Math.max(payload.exp * 1000 - Date.now(), 0),
          2_147_000_000,
        );
        client.data.expirationTimer = setTimeout(
          () => client.disconnect(true),
          delay,
        );
        client.data.expirationTimer.unref();
      }
      if (payload.type === 'CUSTOMER') {
        await this.authenticateCustomer(
          client,
          payload as unknown as CustomerTokenPayload,
        );
        return true;
      }
      await this.authenticateEmployee(
        client,
        payload as unknown as AccessTokenPayload,
      );
      return true;
    } catch {
      return false;
    }
  }

  handleDisconnect(client: TicketSocket) {
    if (client.data.expirationTimer) {
      clearTimeout(client.data.expirationTimer);
    }
    this.logger.debug(`Ticket socket disconnected: ${client.id}`);
  }

  @SubscribeMessage('ticket:join')
  async joinTicket(
    @ConnectedSocket() client: TicketSocket,
    @MessageBody() body: { ticketId?: unknown },
  ) {
    const authenticated = await client.data.authPromise;
    const principal = client.data.principal;
    const ticketId = body?.ticketId;
    if (!authenticated) {
      client.emit('ticket:error', { code: 'UNAUTHORIZED' });
      return { ok: false, code: 'UNAUTHORIZED' };
    }
    if (
      !principal ||
      typeof ticketId !== 'string' ||
      ticketId.length === 0 ||
      ticketId.length > 64
    ) {
      client.emit('ticket:error', { code: 'INVALID_JOIN_REQUEST' });
      return { ok: false, code: 'INVALID_JOIN_REQUEST' };
    }

    const ticket = await this.prisma.withTenant(principal.tenantId, () =>
      this.prisma.ticket.findFirst({
        where: {
          id: ticketId,
          tenantId: principal.tenantId,
          ...(principal.kind === 'CUSTOMER'
            ? { customerId: principal.id }
            : principal.role === UserRole.AGENT
              ? {
                  OR: [{ assigneeId: principal.id }, { status: 'OPEN' }],
                }
              : {}),
        },
        select: { id: true },
      }),
    );
    if (!ticket) {
      client.emit('ticket:error', { code: 'TICKET_NOT_FOUND' });
      return { ok: false, code: 'TICKET_NOT_FOUND' };
    }

    const room =
      principal.kind === 'CUSTOMER'
        ? this.customerRoom(principal.tenantId, ticket.id, principal.id)
        : this.employeeRoom(principal.tenantId, ticket.id, principal.id);
    await client.join(room);
    client.emit('ticket:joined', { ticketId: ticket.id });
    return { ok: true, ticketId: ticket.id };
  }

  @SubscribeMessage('ticket:leave')
  async leaveTicket(
    @ConnectedSocket() client: TicketSocket,
    @MessageBody() body: { ticketId?: unknown },
  ) {
    const authenticated = await client.data.authPromise;
    const principal = client.data.principal;
    if (!authenticated || !principal || typeof body?.ticketId !== 'string') {
      return { ok: false };
    }
    const room =
      principal.kind === 'CUSTOMER'
        ? this.customerRoom(
            principal.tenantId,
            body.ticketId,
            principal.id,
          )
        : this.employeeRoom(
            principal.tenantId,
            body.ticketId,
            principal.id,
          );
    await client.leave(room);
    return { ok: true };
  }

  async publishMessage(input: {
    tenantId: string;
    ticketId: string;
    message: {
      id: string;
      content: string;
      senderId: string;
      senderType: 'USER' | 'CUSTOMER';
      isInternal: boolean;
      createdAt: Date;
    };
  }) {
    try {
      const ticket = await this.findTicket(input.tenantId, input.ticketId);
      if (!ticket) return;
      const event = {
        ticketId: input.ticketId,
        message: input.message,
      };
      const employeeRooms = await this.authorizedEmployeeRooms(
        input.tenantId,
        ticket,
      );
      if (input.message.isInternal) {
        for (const room of employeeRooms) {
          this.server?.to(room).emit('ticket:message', event);
        }
        return;
      }
      for (const room of employeeRooms) {
        this.server?.to(room).emit('ticket:message', event);
      }
      if (await this.customerIsActive(input.tenantId, ticket.customerId)) {
        this.server
          ?.to(
            this.customerRoom(
              input.tenantId,
              ticket.id,
              ticket.customerId,
            ),
          )
          .emit('ticket:message', event);
      }
    } catch {
      this.logger.warn('Skipped real-time ticket message broadcast');
    }
  }

  async publishStatus(input: {
    tenantId: string;
    ticketId: string;
    status: string;
    version: number;
  }) {
    try {
      const ticket = await this.findTicket(input.tenantId, input.ticketId);
      if (!ticket) return;
      const event = {
        ticketId: input.ticketId,
        status: input.status,
        version: input.version,
      };
      const employeeRooms = await this.authorizedEmployeeRooms(
        input.tenantId,
        ticket,
      );
      for (const room of employeeRooms) {
        this.server?.to(room).emit('ticket:status', event);
      }
      if (await this.customerIsActive(input.tenantId, ticket.customerId)) {
        this.server
          ?.to(
            this.customerRoom(
              input.tenantId,
              ticket.id,
              ticket.customerId,
            ),
          )
          .emit('ticket:status', event);
      }
    } catch {
      this.logger.warn('Skipped real-time ticket status broadcast');
    }
  }

  async publishAssignment(input: {
    tenantId: string;
    ticketId: string;
    assigneeId: string;
    version: number;
  }) {
    try {
      const ticket = await this.findTicket(input.tenantId, input.ticketId);
      if (!ticket) return;
      const event = {
        ticketId: input.ticketId,
        assigneeId: input.assigneeId,
        version: input.version,
      };
      const employeeRooms = await this.authorizedEmployeeRooms(
        input.tenantId,
        ticket,
      );
      for (const room of employeeRooms) {
        this.server?.to(room).emit('ticket:assigned', event);
      }
    } catch {
      this.logger.warn('Skipped real-time ticket assignment broadcast');
    }
  }

  private findTicket(tenantId: string, ticketId: string) {
    return this.prisma.withTenant(tenantId, () =>
      this.prisma.ticket.findFirst({
        where: { id: ticketId, tenantId },
        select: {
          id: true,
          status: true,
          assigneeId: true,
          customerId: true,
        },
      }),
    );
  }

  private async authorizedEmployeeRooms(
    tenantId: string,
    ticket: {
      id: string;
      status: string;
      assigneeId: string | null;
    },
  ) {
    const agentScope: Prisma.UserWhereInput =
      ticket.status === 'OPEN'
        ? { role: UserRole.AGENT }
        : { role: UserRole.AGENT, id: ticket.assigneeId ?? '__unassigned__' };
    const employees = await this.prisma.withTenant(tenantId, () =>
      this.prisma.user.findMany({
        where: {
          tenantId,
          status: UserStatus.ACTIVE,
          tenant: { status: TenantStatus.ACTIVE },
          OR: [{ role: UserRole.ADMIN }, agentScope],
        },
        select: { id: true },
      }),
    );
    return employees.map((employee) =>
      this.employeeRoom(tenantId, ticket.id, employee.id),
    );
  }

  private async customerIsActive(tenantId: string, customerId: string) {
    const customer = await this.prisma.withTenant(tenantId, () =>
      this.prisma.customer.findFirst({
        where: {
          id: customerId,
          tenantId,
          status: CustomerStatus.ACTIVE,
          tenant: { status: TenantStatus.ACTIVE },
        },
        select: { id: true },
      }),
    );
    return customer !== null;
  }

  private async authenticateEmployee(
    client: TicketSocket,
    payload: AccessTokenPayload,
  ) {
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.tenantId !== 'string' ||
      !Object.values(UserRole).includes(payload.role)
    ) {
      throw new Error('Invalid employee token');
    }
    const user = await this.prisma.withTenant(payload.tenantId, () =>
      this.prisma.user.findFirst({
        where: {
          id: payload.sub,
          tenantId: payload.tenantId,
          role: payload.role,
          status: UserStatus.ACTIVE,
          tenant: { status: TenantStatus.ACTIVE },
        },
        select: { id: true, tenantId: true, role: true },
      }),
    );
    if (!user) throw new Error('Inactive employee');
    client.data.principal = {
      kind: 'EMPLOYEE',
      id: user.id,
      tenantId: user.tenantId,
      role: user.role,
    };
  }

  private async authenticateCustomer(
    client: TicketSocket,
    payload: CustomerTokenPayload,
  ) {
    if (
      payload.type !== 'CUSTOMER' ||
      typeof payload.sub !== 'string' ||
      typeof payload.tenantId !== 'string'
    ) {
      throw new Error('Invalid customer token');
    }
    const customer = await this.prisma.withTenant(payload.tenantId, () =>
      this.prisma.customer.findFirst({
        where: {
          id: payload.sub,
          tenantId: payload.tenantId,
          status: CustomerStatus.ACTIVE,
          tenant: { status: TenantStatus.ACTIVE },
        },
        select: { id: true, tenantId: true },
      }),
    );
    if (!customer) throw new Error('Inactive customer');
    client.data.principal = {
      kind: 'CUSTOMER',
      id: customer.id,
      tenantId: customer.tenantId,
    };
  }

  private employeeRoom(tenantId: string, ticketId: string, userId: string) {
    return `tenant:${tenantId}:ticket:${ticketId}:employee:${userId}`;
  }

  private customerRoom(tenantId: string, ticketId: string, customerId: string) {
    return `tenant:${tenantId}:ticket:${ticketId}:customer:${customerId}`;
  }
}
