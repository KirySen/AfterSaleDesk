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
      user: { findFirst },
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
