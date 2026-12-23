import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import {
  buildCustomerPhoneIndex,
  normalizePhone,
} from '../../common/utils/phone';
import { NormalizedErpOrder } from '../erp/domain/erp-connector';

@Injectable()
export class OrderSyncService {
  constructor(private readonly prisma: PrismaService) {}

  async buildCustomerIndex(tenantId: string): Promise<Map<string, string | null>> {
    const customers = await this.prisma.customer.findMany({
      where: { tenantId, phone: { not: null } },
      select: { id: true, phone: true },
    });
    return buildCustomerPhoneIndex(customers);
  }

  async upsertFromErp(
    tenantId: string,
    source: string,
    input: NormalizedErpOrder,
    customerIndex?: Map<string, string | null>,
  ): Promise<'created' | 'updated'> {
    this.assertValidOrder(input);
    const index = customerIndex ?? (await this.buildCustomerIndex(tenantId));
    const normalizedPhone = normalizePhone(input.customerPhone);
    const customerId = normalizedPhone
      ? (index.get(normalizedPhone) ?? null)
      : null;
    const itemRows = input.items.map((item) => ({
      sku: item.sku ?? null,
      title: item.title,
      quantity: item.quantity,
      unitAmount: new Prisma.Decimal(item.unitAmount.toFixed(2)),
    }));
    const sharedData = {
      orderNo: input.orderNo,
      customerId,
      customerName: input.customerName ?? null,
      customerPhone: input.customerPhone ?? null,
      amount: new Prisma.Decimal(input.amount.toFixed(2)),
      currency: input.currency || 'CNY',
      status: input.status,
      logisticsSummary: input.logisticsSummary ?? null,
      placedAt: input.placedAt,
      lastSyncedAt: new Date(),
    };

    const existing = await this.prisma.order.findFirst({
      where: { tenantId, source, externalOrderId: input.externalId },
      select: { id: true },
    });

    if (existing) {
      await this.updateOrderWithItems(tenantId, existing.id, sharedData, itemRows);
      return 'updated';
    }

    try {
      await this.prisma.order.create({
        data: {
          tenantId,
          source,
          externalOrderId: input.externalId,
          ...sharedData,
          items: { create: itemRows },
        },
      });
      return 'created';
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const raced = await this.prisma.order.findFirst({
          where: { tenantId, source, externalOrderId: input.externalId },
          select: { id: true },
        });
        if (raced) {
          await this.updateOrderWithItems(
            tenantId,
            raced.id,
            sharedData,
            itemRows,
          );
          return 'updated';
        }
      }
      throw error;
    }
  }

  private async updateOrderWithItems(
    tenantId: string,
    orderId: string,
    data: Prisma.OrderUncheckedUpdateInput,
    items: Prisma.OrderItemCreateWithoutOrderInput[],
  ) {
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id: orderId, tenantId },
        data,
      });
      if (updated.count !== 1) {
        throw new Error('Order disappeared during sync');
      }
      await tx.orderItem.deleteMany({ where: { tenantId, orderId } });
      if (items.length > 0) {
        await tx.orderItem.createMany({
          data: items.map((item) => ({
            tenantId,
            orderId,
            sku: item.sku ?? null,
            title: item.title,
            quantity: item.quantity,
            unitAmount: item.unitAmount,
          })),
        });
      }
    });
  }

  private assertValidOrder(input: NormalizedErpOrder) {
    if (!input.externalId?.trim()) {
      throw new Error('ERP order externalId is required');
    }
    if (!input.orderNo?.trim()) {
      throw new Error('ERP order orderNo is required');
    }
    if (!Number.isFinite(input.amount) || input.amount < 0) {
      throw new Error('ERP order amount must be a non-negative number');
    }
    if (Number.isNaN(input.placedAt.getTime())) {
      throw new Error('ERP order placedAt is invalid');
    }
  }
}
