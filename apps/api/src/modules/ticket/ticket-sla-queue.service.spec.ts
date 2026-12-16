import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/database/prisma.service';
import { TicketSlaQueueService } from './ticket-sla-queue.service';

describe('TicketSlaQueueService', () => {
  const findTicket = jest.fn();
  const updateTicket = jest.fn();
  const createAudit = jest.fn();
  const transaction = jest.fn();
  let service: TicketSlaQueueService;

  beforeEach(() => {
    jest.clearAllMocks();
    const tx = {
      ticket: {
        findFirst: findTicket,
        updateMany: updateTicket,
      },
      auditLog: { create: createAudit },
    };
    transaction.mockImplementation(
      (callback: (client: typeof tx) => unknown) => callback(tx),
    );
    service = new TicketSlaQueueService(
      { get: () => undefined } as unknown as ConfigService,
      {
        $transaction: transaction,
        withTenant: async (_tenantId: string, work: () => unknown) => work(),
      } as unknown as PrismaService,
    );
  });

  it('records an overdue SLA breach once in a transaction', async () => {
    findTicket.mockResolvedValue({
      id: 'ticket-1',
      status: 'IN_PROGRESS',
      slaDueAt: new Date('2026-01-01T00:00:00.000Z'),
      slaAlertedAt: null,
    });
    updateTicket.mockResolvedValue({ count: 1 });
    createAudit.mockResolvedValue({});

    await service.processDueTicket({
      tenantId: 'tenant-1',
      ticketId: 'ticket-1',
      expectedVersion: 4,
    });

    expect(updateTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-1',
          slaAlertedAt: null,
        }),
        data: { slaAlertedAt: expect.any(Date) },
      }),
    );
    expect(createAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorType: 'SYSTEM',
          action: 'TICKET_SLA_BREACHED',
          entityId: 'ticket-1',
        }),
      }),
    );
  });

  it('does not create duplicate breach events when the ticket changed', async () => {
    findTicket.mockResolvedValue({
      id: 'ticket-1',
      status: 'IN_PROGRESS',
      slaDueAt: new Date('2026-01-01T00:00:00.000Z'),
      slaAlertedAt: null,
    });
    updateTicket.mockResolvedValue({ count: 0 });

    await service.processDueTicket({
      tenantId: 'tenant-1',
      ticketId: 'ticket-1',
      expectedVersion: 2,
    });

    expect(createAudit).not.toHaveBeenCalled();
  });

  it('keeps API operation independent when Redis queueing is disabled', async () => {
    await expect(
      service.scheduleTicketCheck(
        'tenant-1',
        'ticket-1',
        new Date(Date.now() + 60_000),
        0,
      ),
    ).resolves.toBeUndefined();
  });
});
