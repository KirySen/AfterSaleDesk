import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  TicketStatus,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { TicketActor, TicketService } from './ticket.service';

describe('TicketService', () => {
  const findFirst = jest.fn();
  const findMany = jest.fn();
  const count = jest.fn();
  const findMessages = jest.fn();
  const findAuditLogs = jest.fn();
  const findManyUsers = jest.fn();
  const findManyCustomers = jest.fn();
  const txUpdateMany = jest.fn();
  const txFindFirst = jest.fn();
  const txCreateAudit = jest.fn();
  const txCreateMessage = jest.fn();
  const transaction = jest.fn();
  let service: TicketService;

  const actor: TicketActor = {
    id: 'agent-1',
    tenantId: 'tenant-1',
    role: UserRole.AGENT,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    const tx = {
      ticket: {
        updateMany: txUpdateMany,
        findFirst: txFindFirst,
      },
      auditLog: { create: txCreateAudit },
      ticketMessage: { create: txCreateMessage },
    };
    transaction.mockImplementation(
      (callback: (client: typeof tx) => unknown) => callback(tx),
    );
    service = new TicketService({
      ticket: { findFirst, findMany, count },
      user: { findFirst, findMany: findManyUsers },
      ticketMessage: { findMany: findMessages },
      auditLog: { findMany: findAuditLogs },
      customer: { findMany: findManyCustomers },
      $transaction: transaction,
    } as unknown as PrismaService);
  });

  it('scopes an agent list to their tenant and assigned/open tickets', async () => {
    findMany.mockResolvedValue([]);
    count.mockResolvedValue(0);

    await service.list(actor, { page: 1, pageSize: 20 });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-1',
          OR: [{ assigneeId: 'agent-1' }, { status: TicketStatus.OPEN }],
        }),
      }),
    );
    expect(count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'tenant-1' }),
      }),
    );
  });

  it('returns not found for a ticket outside the caller tenant', async () => {
    findFirst.mockResolvedValue(null);

    await expect(service.findOne(actor, 'ticket-from-another-tenant')).rejects.toThrow(
      NotFoundException,
    );
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'tenant-1' }),
      }),
    );
  });

  it('builds a tenant-scoped employee timeline from messages and audit events', async () => {
    findFirst.mockResolvedValue({
      id: 'ticket-1',
      tenantId: 'tenant-1',
      status: TicketStatus.IN_PROGRESS,
      version: 1,
      assigneeId: 'agent-1',
    });
    findMessages.mockResolvedValue([
      {
        id: 'message-1',
        senderType: 'USER',
        senderId: 'agent-1',
        content: 'Internal note',
        isInternal: true,
        createdAt: new Date('2026-01-01T10:02:00.000Z'),
      },
    ]);
    findAuditLogs.mockResolvedValue([
      {
        id: 'audit-1',
        actorType: 'CUSTOMER',
        actorRole: null,
        actorId: 'customer-1',
        action: 'TICKET_CREATED',
        metadata: null,
        createdAt: new Date('2026-01-01T10:00:00.000Z'),
      },
    ]);
    findManyUsers.mockResolvedValue([
      { id: 'agent-1', email: 'agent@example.com' },
    ]);
    findManyCustomers.mockResolvedValue([
      { id: 'customer-1', name: 'Customer', phone: '+15555550100' },
    ]);

    const timeline = await service.timeline(actor, 'ticket-1');

    expect(timeline.map((event) => event.id)).toEqual([
      'audit-1',
      'message-1',
    ]);
    expect(timeline[0]).toMatchObject({
      actorName: 'Customer',
      action: 'TICKET_CREATED',
    });
    expect(timeline[1]).toMatchObject({
      actorName: 'agent@example.com',
      isInternal: true,
    });
    expect(findAuditLogs).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-1',
          entityType: 'TICKET',
          entityId: 'ticket-1',
          action: {
            notIn: ['TICKET_MESSAGE_ADDED', 'CUSTOMER_MESSAGE_ADDED'],
          },
        }),
      }),
    );
  });

  it('claims an open ticket with an optimistic version check', async () => {
    findFirst.mockResolvedValue({
      id: 'ticket-1',
      tenantId: 'tenant-1',
      status: TicketStatus.OPEN,
      version: 3,
      assigneeId: null,
    });
    findFirst.mockResolvedValueOnce({
      id: 'ticket-1',
      tenantId: 'tenant-1',
      status: TicketStatus.OPEN,
      version: 3,
      assigneeId: null,
    });
    findFirst.mockResolvedValueOnce({ id: 'agent-1' });
    txUpdateMany.mockResolvedValue({ count: 1 });
    txCreateAudit.mockResolvedValue({});
    txFindFirst.mockResolvedValue({ id: 'ticket-1', status: TicketStatus.ASSIGNED });

    await expect(service.claim(actor, 'ticket-1', 3)).resolves.toEqual({
      id: 'ticket-1',
      status: TicketStatus.ASSIGNED,
    });
    expect(txUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'ticket-1',
          tenantId: 'tenant-1',
          status: TicketStatus.OPEN,
          version: 3,
        }),
        data: expect.objectContaining({
          status: TicketStatus.ASSIGNED,
          assigneeId: 'agent-1',
        }),
      }),
    );
    expect(txCreateAudit).toHaveBeenCalled();
  });

  it('rejects concurrent status changes and does not write an audit event', async () => {
    findFirst.mockResolvedValue({
      id: 'ticket-1',
      tenantId: 'tenant-1',
      status: TicketStatus.ASSIGNED,
      version: 4,
      assigneeId: 'agent-1',
    });
    txUpdateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.changeStatus(actor, 'ticket-1', {
        status: TicketStatus.IN_PROGRESS,
        expectedVersion: 4,
      }),
    ).rejects.toThrow(ConflictException);
    expect(txCreateAudit).not.toHaveBeenCalled();
  });

  it('does not allow staff to simulate a customer reply', async () => {
    findFirst.mockResolvedValue({
      id: 'ticket-1',
      tenantId: 'tenant-1',
      status: TicketStatus.WAITING_CUSTOMER,
      version: 5,
      assigneeId: 'agent-1',
    });

    await expect(
      service.changeStatus(actor, 'ticket-1', {
        status: TicketStatus.IN_PROGRESS,
        expectedVersion: 5,
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('does not allow an agent to return an assigned ticket to the queue', async () => {
    findFirst.mockResolvedValue({
      id: 'ticket-1',
      tenantId: 'tenant-1',
      status: TicketStatus.ASSIGNED,
      version: 2,
      assigneeId: 'agent-1',
    });

    await expect(
      service.changeStatus(actor, 'ticket-1', {
        status: TicketStatus.OPEN,
        expectedVersion: 2,
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });
});
