import { Prisma } from '@prisma/client';
import { OrderSyncService } from './order-sync.service';

function createPrismaMock() {
  const tx = {
    order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    orderItem: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const prisma = {
    customer: { findMany: jest.fn().mockResolvedValue([]) },
    order: {
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    $transaction: jest.fn(async (work: (client: typeof tx) => unknown) => work(tx)),
  };
  return { prisma, tx };
}

const baseOrder = {
  externalId: 'ext-1',
  orderNo: 'SO-1',
  amount: 128.5,
  currency: 'CNY',
  status: 'PAID' as const,
  customerName: '张三',
  customerPhone: '+86 138-0013-8000',
  logisticsSummary: null,
  placedAt: new Date('2026-12-01T08:00:00.000Z'),
  items: [
    { sku: 'SKU-1', title: '商品 A', quantity: 2, unitAmount: 64.25 },
  ],
};

describe('OrderSyncService', () => {
  it('creates a tenant-scoped order linked by normalized unique phone', async () => {
    const { prisma } = createPrismaMock();
    prisma.customer.findMany.mockResolvedValue([
      { id: 'customer-1', phone: '13800138000' },
    ]);
    prisma.order.findFirst.mockResolvedValue(null);
    prisma.order.create.mockResolvedValue({ id: 'order-1' });
    const service = new OrderSyncService(prisma as never);

    await expect(
      service.upsertFromErp('tenant-1', 'MOCK', baseOrder),
    ).resolves.toBe('created');
    expect(prisma.customer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: 'tenant-1', phone: { not: null } },
      }),
    );
    expect(prisma.order.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        source: 'MOCK',
        externalOrderId: 'ext-1',
        customerId: 'customer-1',
        amount: new Prisma.Decimal('128.50'),
        items: {
          create: [
            expect.objectContaining({
              sku: 'SKU-1',
              title: '商品 A',
              quantity: 2,
              unitAmount: new Prisma.Decimal('64.25'),
            }),
          ],
        },
      }),
    });
  });

  it('does not link an order when the phone is shared by two customers', async () => {
    const { prisma } = createPrismaMock();
    prisma.customer.findMany.mockResolvedValue([
      { id: 'customer-1', phone: '13800138000' },
      { id: 'customer-2', phone: '+86 138 0013 8000' },
    ]);
    prisma.order.findFirst.mockResolvedValue(null);
    prisma.order.create.mockResolvedValue({ id: 'order-1' });
    const service = new OrderSyncService(prisma as never);

    await service.upsertFromErp('tenant-1', 'HTTP', baseOrder);
    const createArgs = prisma.order.create.mock.calls[0][0];
    expect(createArgs.data.customerId).toBeNull();
  });

  it('updates an existing order in place and replaces its items without duplicating rows', async () => {
    const { prisma, tx } = createPrismaMock();
    prisma.order.findFirst.mockResolvedValue({ id: 'order-1' });
    const service = new OrderSyncService(prisma as never);
    const index = new Map<string, string | null>([['13800138000', 'customer-1']]);

    await expect(
      service.upsertFromErp(
        'tenant-1',
        'MOCK',
        { ...baseOrder, status: 'SHIPPED' as const },
        index,
      ),
    ).resolves.toBe('updated');
    expect(prisma.order.create).not.toHaveBeenCalled();
    expect(prisma.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: 'tenant-1',
          source: 'MOCK',
          externalOrderId: 'ext-1',
        },
      }),
    );
    expect(tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'order-1', tenantId: 'tenant-1' },
      }),
    );
    expect(tx.orderItem.deleteMany).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', orderId: 'order-1' },
    });
    expect(tx.orderItem.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          tenantId: 'tenant-1',
          orderId: 'order-1',
          title: '商品 A',
        }),
      ],
    });
  });

  it('recovers from a create race by updating the winning row', async () => {
    const { prisma, tx } = createPrismaMock();
    prisma.order.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'order-raced' });
    prisma.order.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('unique conflict', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    const service = new OrderSyncService(prisma as never);

    await expect(
      service.upsertFromErp('tenant-1', 'MOCK', baseOrder),
    ).resolves.toBe('updated');
    expect(tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'order-raced', tenantId: 'tenant-1' },
      }),
    );
  });
});
