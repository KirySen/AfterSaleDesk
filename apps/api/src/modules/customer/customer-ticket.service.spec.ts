import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { TicketStatus } from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { AuthenticatedCustomer } from './customer.types';
import { CustomerTicketService } from './customer-ticket.service';

describe('CustomerTicketService', () => {
  const findFirst = jest.fn();
  const findMany = jest.fn();
  const count = jest.fn();
  const txCreateTicket = jest.fn();
  const txUpdateMany = jest.fn();
  const txCreateMessage = jest.fn();
  const txFindFirst = jest.fn();
  const txCreateAudit = jest.fn();
  const transaction = jest.fn();
  let service: CustomerTicketService;

  const customer: AuthenticatedCustomer = {
    id: 'customer-1',
    tenantId: 'tenant-1',
    name: 'Customer',
    phone: '+15555550100',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    const tx = {
      ticket: {
        create: txCreateTicket,
        updateMany: txUpdateMany,
        findFirst: txFindFirst,
      },
      ticketMessage: { create: txCreateMessage },
      auditLog: { create: txCreateAudit },
    };
    transaction.mockImplementation(
      (callback: (client: typeof tx) => unknown) => callback(tx),
    );
    service = new CustomerTicketService({
      ticket: { findFirst, findMany, count },
      order: { findFirst },
      $transaction: transaction,
    } as unknown as PrismaService);
  });

  it('scopes progress queries to the authenticated customer and filters internal notes', async () => {
    findMany.mockResolvedValue([]);
    count.mockResolvedValue(0);

    await service.list(customer, { page: 1, pageSize: 10 });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: 'tenant-1',
          customerId: 'customer-1',
        },
        select: expect.objectContaining({
          messages: expect.objectContaining({
            where: { isInternal: false },
          }),
          attachments: expect.objectContaining({
            where: { isInternal: false },
          }),
        }),
      }),
    );
  });

  it('hides another customer’s ticket as not found', async () => {
    findFirst.mockResolvedValue(null);

    await expect(service.findOne(customer, 'foreign-ticket')).rejects.toThrow(
      NotFoundException,
    );
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'foreign-ticket',
          tenantId: 'tenant-1',
          customerId: 'customer-1',
        },
      }),
    );
  });

  it('creates a ticket, first public message and audit record in one transaction', async () => {
    txCreateTicket.mockResolvedValue({
      id: 'ticket-1',
      status: TicketStatus.OPEN,
      messages: [{ content: 'First description', isInternal: false }],
    });
    txCreateAudit.mockResolvedValue({});

    await expect(
      service.create(customer, {
        subject: 'Broken item',
        description: 'First description',
      }),
    ).resolves.toMatchObject({
      id: 'ticket-1',
      status: TicketStatus.OPEN,
    });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(txCreateTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: 'tenant-1',
          customerId: 'customer-1',
          messages: {
            create: expect.objectContaining({
              senderType: 'CUSTOMER',
              isInternal: false,
              content: 'First description',
            }),
          },
        }),
      }),
    );
    expect(txCreateAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorType: 'CUSTOMER',
          action: 'TICKET_CREATED',
        }),
      }),
    );
  });

  it('rejects an order that is not owned by the authenticated customer', async () => {
    findFirst.mockResolvedValue(null);

    await expect(
      service.create(customer, {
        subject: 'Broken item',
        description: 'First description',
        orderId: 'foreign-order',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('reopens a waiting ticket and adds a public reply atomically', async () => {
    findFirst.mockResolvedValue({
      id: 'ticket-1',
      status: TicketStatus.WAITING_CUSTOMER,
      version: 5,
    });
    txUpdateMany.mockResolvedValue({ count: 1 });
    txCreateMessage.mockResolvedValue({
      id: 'message-1',
      isInternal: false,
    });
    txCreateAudit.mockResolvedValue({});

    await expect(
      service.addMessage(customer, 'ticket-1', {
        content: 'Additional details',
      }),
    ).resolves.toMatchObject({ id: 'message-1' });
    expect(txUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          customerId: 'customer-1',
          tenantId: 'tenant-1',
          version: 5,
          status: TicketStatus.WAITING_CUSTOMER,
        }),
        data: expect.objectContaining({
          status: TicketStatus.IN_PROGRESS,
        }),
      }),
    );
    expect(txCreateMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          senderType: 'CUSTOMER',
          isInternal: false,
        }),
      }),
    );
  });

  it('rejects stale close attempts', async () => {
    findFirst.mockResolvedValue({
      id: 'ticket-1',
      status: TicketStatus.RESOLVED,
      version: 8,
    });

    await expect(
      service.close(customer, 'ticket-1', { expectedVersion: 7 }),
    ).rejects.toThrow(ConflictException);
    expect(transaction).not.toHaveBeenCalled();
  });
});
