import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  OrderStatus,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  ProductAvailability,
  TenantStatus,
} from '@prisma/client';
import { createReadStream, promises as fs } from 'node:fs';
import { extname, resolve } from 'node:path';
import { PrismaService } from '../../common/database/prisma.service';
import { UploadedImage } from '../attachment/attachment.service';
import { MAX_IMAGE_BYTES } from '../attachment/image-upload.options';
import { AuthenticatedUser } from '../auth/auth.types';
import { AuthenticatedCustomer } from '../customer/customer.types';
import { customerOrderSelect } from '../order/order.service';
import { resolveOnlineSalesState } from './domain/online-sales-gate';
import { generateStorefrontOrderNo } from './domain/order-number';
import { isStorefrontLearningMode } from './domain/storefront-learning-mode';
import { PAYMENT_GATEWAY, type PaymentGateway } from './domain/payment-gateway';
import {
  AddCartItemDto,
  ConfirmPaymentDto,
  CreateStorefrontOrderDto,
  ShipOrderDto,
  UpdateCartItemDto,
} from './dto/commerce.dto';

const DEFAULT_SHIPPING_FEE = new Prisma.Decimal('12.00');
const DEFAULT_FREE_SHIPPING_THRESHOLD = new Prisma.Decimal('199.00');
const DEFAULT_SHIPPING_NOTICE =
  '下单后 48 小时内发货，发货后可在订单详情查询物流轨迹。';
const MAX_CART_QUANTITY = 99;
const STOCK_RESERVATION_TTL_MS = 15 * 60 * 1000;
const DEFAULT_STOCK_RELEASE_INTERVAL_MS = 30_000;

interface TenantRef {
  id: string;
  name: string;
  slug: string;
}

interface CommerceSetting {
  onlineSalesEnabled: boolean;
  onlineSalesApprovalRef: string | null;
  onlineSalesMarket: string | null;
  shippingFee: Prisma.Decimal;
  freeShippingThreshold: Prisma.Decimal | null;
  shippingNotice: string;
}

type CartProduct = Prisma.ProductGetPayload<{
  include: { category: true };
}>;

type CartRow = Prisma.CartItemGetPayload<{
  include: { product: { include: { category: true } } };
}>;

const adminOrderInclude = {
  customer: { select: { id: true, name: true, phone: true } },
  items: { orderBy: { id: Prisma.SortOrder.asc } },
  payments: { orderBy: { createdAt: Prisma.SortOrder.desc } },
} satisfies Prisma.OrderInclude;

@Injectable()
export class StorefrontCommerceService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(StorefrontCommerceService.name);
  private stockReleaseTimer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(PAYMENT_GATEWAY)
    private readonly paymentGateway: PaymentGateway,
  ) {}

  onModuleInit() {
    const configured = Number(
      this.config.get<string>('STOREFRONT_STOCK_RELEASE_INTERVAL_MS') ??
        DEFAULT_STOCK_RELEASE_INTERVAL_MS,
    );
    if (!Number.isFinite(configured) || configured <= 0) return;
    this.stockReleaseTimer = setInterval(() => {
      void this.releaseExpiredStockReservations().catch((error) => {
        this.logger.error(
          `释放超时库存失败：${error instanceof Error ? error.message : String(error)}`,
        );
      });
    }, configured);
    this.stockReleaseTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.stockReleaseTimer) {
      clearInterval(this.stockReleaseTimer);
      this.stockReleaseTimer = undefined;
    }
  }

  get paymentDriver() {
    return this.paymentGateway.driver;
  }

  private learningModeEnabled() {
    return isStorefrontLearningMode({
      nodeEnv: this.config.get<string>('NODE_ENV'),
      configured: this.config.get<string>('STOREFRONT_LEARNING_MODE'),
      paymentDriver: this.paymentGateway.driver,
    });
  }

  async getCart(tenantRef: string, customer: AuthenticatedCustomer) {
    const tenant = await this.requireTenantCustomer(tenantRef, customer);
    return this.prisma.withTenant(tenant.id, async () => {
      const { setting } = await this.requireCheckoutEnabled(tenant);
      return this.buildCart(tenant.id, customer.id, setting);
    });
  }

  async addCartItem(
    tenantRef: string,
    customer: AuthenticatedCustomer,
    input: AddCartItemDto,
  ) {
    const tenant = await this.requireTenantCustomer(tenantRef, customer);
    return this.prisma.withTenant(tenant.id, async () => {
      const { setting } = await this.requireCheckoutEnabled(tenant);
      const product = await this.prisma.product.findFirst({
        where: { id: input.productId, tenantId: tenant.id },
        include: { category: true },
      });
      if (!product) throw new NotFoundException('Product not found');
      const reason = this.productBlockReason(product);
      if (reason) {
        throw new BadRequestException({
          code: 'PRODUCT_NOT_PURCHASABLE',
          message: `无法加入购物车：${reason}`,
        });
      }
      const existingRows = await this.prisma.cartItem.findMany({
        where: { tenantId: tenant.id, customerId: customer.id },
        include: { product: { select: { currency: true } } },
      });
      if (
        existingRows.some(
          (row) => row.product.currency !== product.currency,
        )
      ) {
        throw new BadRequestException({
          code: 'MIXED_CURRENCY',
          message: '购物车暂不支持混合币种商品，请先清空其他币种商品',
        });
      }
      const existing = existingRows.find(
        (row) => row.productId === product.id,
      );
      const nextQuantity = (existing?.quantity ?? 0) + input.quantity;
      if (nextQuantity > MAX_CART_QUANTITY) {
        throw new BadRequestException({
          code: 'CART_QUANTITY_LIMIT',
          message: `单件商品最多购买 ${MAX_CART_QUANTITY} 件`,
        });
      }
      if (nextQuantity > product.stock) {
        throw new ConflictException({
          code: 'INSUFFICIENT_STOCK',
          message:
            product.stock <= 0
              ? `库存不足：${product.name} 当前已无库存`
              : `库存不足：${product.name} 当前可用 ${product.stock} 件`,
          details: {
            items: [
              {
                productId: product.id,
                name: product.name,
                requested: nextQuantity,
                available: product.stock,
              },
            ],
          },
        });
      }
      await this.prisma.cartItem.upsert({
        where: {
          tenantId_customerId_productId: {
            tenantId: tenant.id,
            customerId: customer.id,
            productId: product.id,
          },
        },
        create: {
          tenantId: tenant.id,
          customerId: customer.id,
          productId: product.id,
          quantity: nextQuantity,
        },
        update: { quantity: nextQuantity },
      });
      return this.buildCart(tenant.id, customer.id, setting);
    });
  }

  async updateCartItem(
    tenantRef: string,
    customer: AuthenticatedCustomer,
    productId: string,
    input: UpdateCartItemDto,
  ) {
    const tenant = await this.requireTenantCustomer(tenantRef, customer);
    return this.prisma.withTenant(tenant.id, async () => {
      const { setting } = await this.requireCheckoutEnabled(tenant);
      const row = await this.prisma.cartItem.findUnique({
        where: {
          tenantId_customerId_productId: {
            tenantId: tenant.id,
            customerId: customer.id,
            productId,
          },
        },
        include: { product: { include: { category: true } } },
      });
      if (!row) {
        throw new NotFoundException({
          code: 'CART_ITEM_NOT_FOUND',
          message: '购物车中没有该商品',
        });
      }
      const reason = this.productBlockReason(row.product);
      if (reason) {
        throw new BadRequestException({
          code: 'PRODUCT_NOT_PURCHASABLE',
          message: `${row.product.name}：${reason}`,
        });
      }
      if (input.quantity === row.quantity) {
        return this.buildCart(tenant.id, customer.id, setting);
      }
      const stockMessage = (name: string, stock: number) =>
        stock <= 0
          ? `库存不足：${name} 当前已无库存，请移除商品`
          : `库存不足：${name} 当前可用 ${stock} 件，最多可购买 ${stock} 件`;
      // Quantity may already exceed stock when an admin lowers stock after the
      // item was added. Always allow decreasing so the user can recover,
      // while every increase is checked immediately against live stock.
      const isDecreasing = input.quantity < row.quantity;
      if (input.quantity > row.product.stock && !isDecreasing) {
        throw new ConflictException({
          code: 'INSUFFICIENT_STOCK',
          message: stockMessage(row.product.name, row.product.stock),
          details: {
            items: [
              {
                productId: row.product.id,
                name: row.product.name,
                requested: input.quantity,
                available: row.product.stock,
              },
            ],
          },
        });
      }
      await this.prisma.cartItem.update({
        where: { id: row.id },
        data: { quantity: input.quantity },
      });
      return this.buildCart(tenant.id, customer.id, setting);
    });
  }

  async removeCartItem(
    tenantRef: string,
    customer: AuthenticatedCustomer,
    productId: string,
  ) {
    const tenant = await this.requireTenantCustomer(tenantRef, customer);
    return this.prisma.withTenant(tenant.id, async () => {
      const { setting } = await this.requireCheckoutEnabled(tenant);
      await this.prisma.cartItem.deleteMany({
        where: { tenantId: tenant.id, customerId: customer.id, productId },
      });
      return this.buildCart(tenant.id, customer.id, setting);
    });
  }

  async clearCart(tenantRef: string, customer: AuthenticatedCustomer) {
    const tenant = await this.requireTenantCustomer(tenantRef, customer);
    return this.prisma.withTenant(tenant.id, async () => {
      const { setting } = await this.requireCheckoutEnabled(tenant);
      await this.prisma.cartItem.deleteMany({
        where: { tenantId: tenant.id, customerId: customer.id },
      });
      return this.buildCart(tenant.id, customer.id, setting);
    });
  }

  async createOrder(
    tenantRef: string,
    customer: AuthenticatedCustomer,
    input: CreateStorefrontOrderDto,
  ) {
    const tenant = await this.requireTenantCustomer(tenantRef, customer);
    return this.prisma.withTenant(tenant.id, async () => {
      const { setting } = await this.requireCheckoutEnabled(tenant);
      const rows = await this.prisma.cartItem.findMany({
        where: { tenantId: tenant.id, customerId: customer.id },
        include: { product: { include: { category: true } } },
        orderBy: { createdAt: 'asc' },
      });
      if (!rows.length) {
        throw new BadRequestException({
          code: 'CART_EMPTY',
          message: '购物车为空，请先选择商品',
        });
      }
      for (const row of rows) {
        const reason = this.productBlockReason(row.product);
        if (reason) {
          throw new BadRequestException({
            code: 'PRODUCT_NOT_PURCHASABLE',
            message: `${row.product.name}：${reason}，请调整购物车后再结算`,
          });
        }
      }
      const currency = rows[0].product.currency;
      if (rows.some((row) => row.product.currency !== currency)) {
        throw new BadRequestException({
          code: 'MIXED_CURRENCY',
          message: '购物车暂不支持混合币种商品',
        });
      }
      const subtotal = rows.reduce(
        (sum, row) =>
          sum.add(
            (row.product.referencePrice ?? new Prisma.Decimal(0)).mul(
              row.quantity,
            ),
          ),
        new Prisma.Decimal(0),
      );
      const shippingFee = this.calculateShippingFee(subtotal, setting);
      const total = subtotal.add(shippingFee);

      // Conditional cart consumption: only the first concurrent checkout can
      // clear these rows, preventing duplicate orders from double submits.
      const cleared = await this.prisma.cartItem.deleteMany({
        where: { tenantId: tenant.id, customerId: customer.id },
      });
      if (cleared.count !== rows.length) {
        throw new BadRequestException({
          code: 'CART_CHANGED',
          message: '购物车已发生变化，请刷新后重试',
        });
      }

      // Reserve every cart item in the same transaction. Conditional updates
      // let the database serialize concurrent buyers competing for last stock;
      // any shortage throws and rolls back the whole order (including stock
      // and cart changes already made in this transaction).
      const requestedItems = rows
        .map((row) => ({
          productId: row.productId,
          name: row.product.name,
          quantity: row.quantity,
        }))
        .sort((a, b) => a.productId.localeCompare(b.productId));
      const shortages: Array<{
        productId: string;
        name: string;
        requested: number;
        available: number;
      }> = [];
      for (const item of requestedItems) {
        const updated = await this.prisma.product.updateMany({
          where: {
            tenantId: tenant.id,
            id: item.productId,
            stock: { gte: item.quantity },
          },
          data: { stock: { decrement: item.quantity } },
        });
        if (updated.count !== 1) {
          const current = await this.prisma.product.findFirst({
            where: { tenantId: tenant.id, id: item.productId },
            select: { stock: true },
          });
          shortages.push({
            productId: item.productId,
            name: item.name,
            requested: item.quantity,
            available: Math.max(0, current?.stock ?? 0),
          });
        }
      }
      if (shortages.length) {
        const details = shortages
          .map((item) =>
            item.available > 0
              ? `${item.name}（需要 ${item.requested} 件，当前仅剩 ${item.available} 件）`
              : `${item.name}（需要 ${item.requested} 件，当前已无库存）`,
          )
          .join('、');
        throw new ConflictException({
          code: 'INSUFFICIENT_STOCK',
          message: `库存不足，请删除或减少以下商品后重试：${details}`,
          details: { items: shortages },
        });
      }

      const now = new Date();
      const order = await this.prisma.order.create({
        data: {
          tenantId: tenant.id,
          orderNo: generateStorefrontOrderNo(),
          customerId: customer.id,
          customerName: input.shippingName,
          customerPhone: input.shippingPhone,
          amount: total,
          subtotalAmount: subtotal,
          shippingFee,
          currency,
          status: OrderStatus.PENDING_PAYMENT,
          source: 'STOREFRONT',
          placedAt: now,
          stockReservedAt: now,
          stockReservationExpiresAt: new Date(
            now.getTime() + STOCK_RESERVATION_TTL_MS,
          ),
          shippingName: input.shippingName,
          shippingPhone: input.shippingPhone,
          shippingAddress: input.shippingAddress,
          items: {
            create: rows.map((row) => ({
              productId: row.product.id,
              sku: row.product.slug,
              title: row.product.name,
              quantity: row.quantity,
              unitAmount: row.product.referencePrice ?? new Prisma.Decimal(0),
            })),
          },
        },
      });
      await this.writeCustomerAudit(
        tenant.id,
        customer.id,
        'STOREFRONT_ORDER_CREATED',
        order.id,
        {
          orderNo: order.orderNo,
          itemCount: rows.reduce((sum, row) => sum + row.quantity, 0),
          total: total.toFixed(2),
          stockReservationExpiresAt: order.stockReservationExpiresAt?.toISOString(),
        },
      );
      return this.presentCustomerOrder(tenant.id, customer.id, order.id);
    });
  }

  async createPayment(
    tenantRef: string,
    customer: AuthenticatedCustomer,
    orderId: string,
  ) {
    const tenant = await this.requireTenantCustomer(tenantRef, customer);
    const result = await this.prisma.withTenant(tenant.id, async () => {
      await this.requireCheckoutEnabled(tenant);
      const order = await this.prisma.order.findFirst({
        where: {
          id: orderId,
          tenantId: tenant.id,
          customerId: customer.id,
          source: 'STOREFRONT',
        },
      });
      if (!order) throw new NotFoundException('Order not found');
      if (order.status !== OrderStatus.PENDING_PAYMENT) {
        throw new ConflictException({
          code: 'ORDER_NOT_PAYABLE',
          message: '当前订单状态不可支付',
        });
      }
      if (this.isReservationExpired(order)) {
        // The background release job cancels the order and restores stock.
        // Throwing here would roll back the request transaction, so the
        // request only rejects payment and lets the idempotent job release.
        return { expired: true as const };
      }
      const orderItems = await this.prisma.orderItem.findMany({
        where: { orderId: order.id, tenantId: tenant.id },
        select: { productId: true },
      });
      const productIds = orderItems
        .map((item) => item.productId)
        .filter((productId): productId is string => Boolean(productId));
      const eligibleCount = await this.prisma.product.count({
        where: {
          tenantId: tenant.id,
          id: { in: productIds },
          onlineSaleEligible: true,
        },
      });
      if (
        !this.learningModeEnabled() &&
        (!orderItems.length ||
          productIds.length !== orderItems.length ||
          eligibleCount !== orderItems.length)
      ) {
        throw new ConflictException({
          code: 'PRODUCT_NOT_ONLINE_ELIGIBLE',
          message: '订单包含未获准线上销售的商品，请联系客服处理',
        });
      }
      let payment = await this.prisma.payment.findFirst({
        where: {
          tenantId: tenant.id,
          orderId: order.id,
          customerId: customer.id,
          status: PaymentStatus.PENDING,
        },
        orderBy: { createdAt: 'desc' },
      });
      if (!payment) {
        payment = await this.prisma.payment.create({
          data: {
            tenantId: tenant.id,
            orderId: order.id,
            customerId: customer.id,
            provider:
              this.paymentGateway.driver === 'alipay'
                ? PaymentProvider.ALIPAY
                : PaymentProvider.MOCK,
            status: PaymentStatus.PENDING,
            amount: order.amount,
            currency: order.currency,
          },
        });
      }
      let checkoutUrl: string | undefined;
      if (
        !payment.providerPaymentId ||
        this.paymentGateway.driver === 'alipay'
      ) {
        const intent = await this.paymentGateway.createPayment({
          tenantId: tenant.id,
          orderId: order.id,
          orderNo: order.orderNo,
          paymentId: payment.id,
          customerId: customer.id,
          amount: order.amount.toFixed(2),
          currency: order.currency,
        });
        checkoutUrl = intent.checkoutUrl;
        payment = await this.prisma.payment.update({
          where: { id: payment.id },
          data: {
            providerPaymentId: intent.providerPaymentId,
            provider:
              this.paymentGateway.driver === 'alipay'
                ? PaymentProvider.ALIPAY
                : PaymentProvider.MOCK,
          },
        });
      }
      return {
        expired: false as const,
        data: {
          payment: this.presentPayment(payment),
          order: await this.presentCustomerOrder(
            tenant.id,
            customer.id,
            order.id,
          ),
          gateway: {
            driver: this.paymentGateway.driver,
            mode: this.paymentGateway.driver === 'alipay' ? 'live' : 'mock',
            message:
              this.paymentGateway.driver === 'alipay'
                ? '将跳转支付宝收银台；付款状态以支付宝验签通知为准'
                : '本地模拟支付网关不会产生真实扣款',
            ...(checkoutUrl ? { checkoutUrl } : {}),
          },
        },
      };
    });
    if (result.expired) {
      throw new ConflictException({
        code: 'ORDER_EXPIRED',
        message: '订单已超过 15 分钟付款时限，库存已释放，请重新下单',
      });
    }
    return result.data;
  }

  async confirmPayment(
    tenantRef: string,
    customer: AuthenticatedCustomer,
    orderId: string,
    paymentId: string,
    input: ConfirmPaymentDto,
  ) {
    const tenant = await this.requireTenantCustomer(tenantRef, customer);
    const result = await this.prisma.withTenant(tenant.id, async () => {
      const payment = await this.prisma.payment.findFirst({
        where: {
          id: paymentId,
          orderId,
          tenantId: tenant.id,
          customerId: customer.id,
        },
      });
      if (!payment) throw new NotFoundException('Payment not found');
      if (this.paymentGateway.driver !== 'mock') {
        throw new ConflictException({
          code: 'PAYMENT_CONFIRMATION_UNAVAILABLE',
          message: '真实支付只能由支付宝验签通知确认',
        });
      }
      const order = await this.prisma.order.findFirst({
        where: {
          id: orderId,
          tenantId: tenant.id,
          customerId: customer.id,
          source: 'STOREFRONT',
        },
      });
      if (!order) throw new NotFoundException('Order not found');
      if (payment.status === PaymentStatus.PAID) {
        return {
          expired: false as const,
          data: {
            success: true,
            payment: this.presentPayment(payment),
            order: await this.presentCustomerOrder(
              tenant.id,
              customer.id,
              order.id,
            ),
          },
        };
      }
      if (payment.status !== PaymentStatus.PENDING) {
        throw new ConflictException({
          code: 'PAYMENT_NOT_PENDING',
          message: '支付单已失效，请重新发起支付',
        });
      }
      if (order.status !== OrderStatus.PENDING_PAYMENT) {
        throw new ConflictException({
          code: 'ORDER_NOT_PAYABLE',
          message: '当前订单状态不可支付',
        });
      }
      if (this.isReservationExpired(order)) {
        return { expired: true as const };
      }

      const gatewayResult = await this.paymentGateway.confirmPayment({
        providerPaymentId: payment.providerPaymentId,
        outcome: input.outcome,
      });
      if (gatewayResult.status === 'FAILED') {
        const failed = await this.prisma.payment.update({
          where: { id: payment.id },
          data: {
            status: PaymentStatus.FAILED,
            failureReason: gatewayResult.failureReason ?? '支付失败',
          },
        });
        await this.writeCustomerAudit(
          tenant.id,
          customer.id,
          'STOREFRONT_PAYMENT_FAILED',
          order.id,
          { paymentId: failed.id },
        );
        return {
          expired: false as const,
          data: {
            success: false,
            code: 'PAYMENT_FAILED',
            message: '支付未完成，请重试',
            payment: this.presentPayment(failed),
            order: await this.presentCustomerOrder(
              tenant.id,
              customer.id,
              order.id,
            ),
          },
        };
      }

      const now = new Date();
      // Lock the order first, then the payment, so payment confirmation and
      // reservation expiry/cancellation always contend in the same order.
      const orderPaid = await this.prisma.order.updateMany({
        where: {
          id: order.id,
          tenantId: tenant.id,
          customerId: customer.id,
          status: OrderStatus.PENDING_PAYMENT,
          stockReleasedAt: null,
          OR: [
            { stockReservationExpiresAt: null },
            { stockReservationExpiresAt: { gt: now } },
          ],
        },
        data: {
          status: OrderStatus.PAID,
          stockReservationExpiresAt: null,
        },
      });
      if (orderPaid.count !== 1) {
        const [latestOrder, latestPayment] = await Promise.all([
          this.prisma.order.findUnique({ where: { id: order.id } }),
          this.prisma.payment.findUnique({ where: { id: payment.id } }),
        ]);
        if (
          latestOrder?.status === OrderStatus.PAID &&
          latestPayment?.status === PaymentStatus.PAID
        ) {
          return {
            expired: false as const,
            data: {
              success: true,
              payment: this.presentPayment(latestPayment),
              order: await this.presentCustomerOrder(
                tenant.id,
                customer.id,
                order.id,
              ),
            },
          };
        }
        if (latestOrder?.status === OrderStatus.CANCELLED) {
          return { expired: true as const };
        }
        if (
          latestOrder?.status === OrderStatus.PENDING_PAYMENT &&
          this.isReservationExpired(latestOrder, now)
        ) {
          return { expired: true as const };
        }
        throw new ConflictException({
          code: 'ORDER_NOT_PAYABLE',
          message: '当前订单状态不可支付或已超时，请刷新后重试',
        });
      }
      const paid = await this.prisma.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.PAID,
          paidAt: now,
          failureReason: null,
        },
      });
      if (paid.count !== 1) {
        const latest = await this.prisma.payment.findUniqueOrThrow({
          where: { id: payment.id },
        });
        if (latest.status !== PaymentStatus.PAID) {
          throw new ConflictException({
            code: 'PAYMENT_NOT_PENDING',
            message: '支付单已失效，请重新发起支付',
          });
        }
      }
      await this.writeCustomerAudit(
        tenant.id,
        customer.id,
        'STOREFRONT_PAYMENT_SUCCEEDED',
        order.id,
        { paymentId: payment.id, amount: payment.amount.toFixed(2) },
      );
      const paidPayment = await this.prisma.payment.findUniqueOrThrow({
        where: { id: payment.id },
      });
      return {
        expired: false as const,
        data: {
          success: true,
          payment: this.presentPayment(paidPayment),
          order: await this.presentCustomerOrder(
            tenant.id,
            customer.id,
            order.id,
          ),
        },
      };
    });
    if (result.expired) {
      throw new ConflictException({
        code: 'ORDER_EXPIRED',
        message: '订单已超过 15 分钟付款时限，库存已释放，请重新下单',
      });
    }
    return result.data;
  }

  async processAlipayNotification(params: Record<string, string>) {
    const notification = this.paymentGateway.parseNotification?.(params);
    if (!notification) return false;
    const matches = await this.prisma.payment.findMany({
      where: {
        provider: PaymentProvider.ALIPAY,
        providerPaymentId: notification.orderNo,
      },
      include: {
        order: {
          select: { id: true, status: true, amount: true, source: true },
        },
      },
      take: 2,
    });
    if (matches.length !== 1) return false;
    const matched = matches[0];
    if (
      matched.order.source !== 'STOREFRONT' ||
      !new Prisma.Decimal(notification.amount).equals(matched.amount) ||
      !new Prisma.Decimal(notification.amount).equals(matched.order.amount)
    ) {
      return false;
    }
    return this.prisma.withTenant(matched.tenantId, async () => {
      let payment = await this.prisma.payment.findUnique({
        where: { id: matched.id },
      });
      let order = await this.prisma.order.findUnique({
        where: { id: matched.order.id },
      });
      if (!payment || !order) {
        return false;
      }
      if (payment.status === PaymentStatus.PAID) return true;
      if (notification.tradeStatus === 'TRADE_CLOSED') {
        if (payment.status === PaymentStatus.PENDING) {
          await this.prisma.payment.updateMany({
            where: { id: payment.id, status: PaymentStatus.PENDING },
            data: {
              status: PaymentStatus.FAILED,
              failureReason: '支付宝交易已关闭',
            },
          });
        }
        return true;
      }
      if (
        notification.tradeStatus !== 'TRADE_SUCCESS' &&
        notification.tradeStatus !== 'TRADE_FINISHED'
      ) {
        return true;
      }
      if (
        payment.status !== PaymentStatus.PENDING &&
        payment.status !== PaymentStatus.CANCELLED
      ) {
        return false;
      }
      const now = new Date();
      if (
        order.status === OrderStatus.PENDING_PAYMENT &&
        this.isReservationExpired(order, now)
      ) {
        await this.expireStockReservation(matched.tenantId, order.id, now);
        payment = await this.prisma.payment.findUnique({
          where: { id: matched.id },
        });
        order = await this.prisma.order.findUnique({
          where: { id: matched.order.id },
        });
        if (!payment || !order) return false;
        if (payment.status === PaymentStatus.PAID) return true;
      }
      let paidAfterCancellation =
        payment.status === PaymentStatus.CANCELLED &&
        order.status === OrderStatus.CANCELLED;
      if (!paidAfterCancellation && order.status !== OrderStatus.PENDING_PAYMENT) {
        return false;
      }
      if (!paidAfterCancellation) {
        const orderUpdated = await this.prisma.order.updateMany({
          where: {
            id: order.id,
            tenantId: matched.tenantId,
            source: 'STOREFRONT',
            status: OrderStatus.PENDING_PAYMENT,
            OR: [
              { stockReservationExpiresAt: null },
              { stockReservationExpiresAt: { gt: now } },
            ],
          },
          data: {
            status: OrderStatus.PAID,
            stockReservationExpiresAt: null,
          },
        });
        if (orderUpdated.count !== 1) {
          const [latestOrder, latestPayment] = await Promise.all([
            this.prisma.order.findUnique({ where: { id: order.id } }),
            this.prisma.payment.findUnique({ where: { id: payment.id } }),
          ]);
          if (
            latestOrder?.status === OrderStatus.PAID &&
            latestPayment?.status === PaymentStatus.PAID
          ) {
            return true;
          }
          if (
            latestOrder?.status === OrderStatus.CANCELLED &&
            latestPayment?.status === PaymentStatus.CANCELLED
          ) {
            order = latestOrder;
            payment = latestPayment;
            paidAfterCancellation = true;
          } else {
            throw new ConflictException('支付宝通知已验签，但订单状态已变化');
          }
        }
      }
      const paymentUpdated = await this.prisma.payment.updateMany({
        where: { id: payment.id, status: payment.status },
        data: {
          status: PaymentStatus.PAID,
          paidAt: now,
          failureReason: null,
        },
      });
      if (paymentUpdated.count !== 1) {
        const latest = await this.prisma.payment.findUnique({
          where: { id: payment.id },
        });
        return latest?.status === PaymentStatus.PAID;
      }
      await this.prisma.auditLog.create({
        data: {
          tenantId: matched.tenantId,
          actorId: 'alipay',
          actorType: 'SYSTEM',
          action: paidAfterCancellation
            ? 'STOREFRONT_ALIPAY_PAYMENT_AFTER_CANCELLATION'
            : 'STOREFRONT_ALIPAY_PAYMENT_SUCCEEDED',
          entityType: 'ORDER',
          entityId: order.id,
          metadata: {
            paymentId: payment.id,
            tradeNo: notification.tradeNo,
            amount: payment.amount.toFixed(2),
            paidAfterCancellation,
          },
        },
      });
      return true;
    });
  }

  async cancelOrder(
    tenantRef: string,
    customer: AuthenticatedCustomer,
    orderId: string,
  ) {
    const tenant = await this.requireTenantCustomer(tenantRef, customer);
    return this.prisma.withTenant(tenant.id, async () => {
      const order = await this.prisma.order.findFirst({
        where: {
          id: orderId,
          tenantId: tenant.id,
          customerId: customer.id,
          source: 'STOREFRONT',
        },
      });
      if (!order) throw new NotFoundException('Order not found');
      if (order.status === OrderStatus.CANCELLED) {
        return this.presentCustomerOrder(tenant.id, customer.id, order.id);
      }
      if (
        order.status !== OrderStatus.PENDING_CONFIRMATION &&
        order.status !== OrderStatus.PENDING_PAYMENT
      ) {
        throw new ConflictException({
          code: 'ORDER_NOT_CANCELLABLE',
          message: '仅待付款订单可以直接取消',
        });
      }
      const now = new Date();
      const hasReservedStock =
        Boolean(order.stockReservedAt) && !order.stockReleasedAt;
      const cancelled = await this.prisma.order.updateMany({
        where: {
          id: order.id,
          tenantId: tenant.id,
          status: order.status,
          stockReleasedAt: order.stockReleasedAt,
        },
        data: {
          status: OrderStatus.CANCELLED,
          ...(hasReservedStock ? { stockReleasedAt: now } : {}),
        },
      });
      if (cancelled.count !== 1) {
        const latest = await this.prisma.order.findFirst({
          where: { id: order.id, tenantId: tenant.id },
          select: { status: true },
        });
        if (latest?.status === OrderStatus.CANCELLED) {
          return this.presentCustomerOrder(tenant.id, customer.id, order.id);
        }
        throw new ConflictException({
          code: 'ORDER_NOT_CANCELLABLE',
          message: '订单状态已发生变化，请刷新后重试',
        });
      }
      if (hasReservedStock) {
        await this.restoreReservedStock(tenant.id, order.id);
      }
      await this.prisma.payment.updateMany({
        where: {
          tenantId: tenant.id,
          orderId: order.id,
          status: PaymentStatus.PENDING,
        },
        data: { status: PaymentStatus.CANCELLED },
      });
      await this.writeCustomerAudit(
        tenant.id,
        customer.id,
        'STOREFRONT_ORDER_CANCELLED',
        order.id,
        { orderNo: order.orderNo, stockReleased: hasReservedStock },
      );
      return this.presentCustomerOrder(tenant.id, customer.id, order.id);
    });
  }

  async confirmReceipt(
    tenantRef: string,
    customer: AuthenticatedCustomer,
    orderId: string,
  ) {
    const tenant = await this.requireTenantCustomer(tenantRef, customer);
    return this.prisma.withTenant(tenant.id, async () => {
      const order = await this.prisma.order.findFirst({
        where: {
          id: orderId,
          tenantId: tenant.id,
          customerId: customer.id,
          source: 'STOREFRONT',
        },
      });
      if (!order) throw new NotFoundException('Order not found');
      if (order.status === OrderStatus.COMPLETED) {
        return this.presentCustomerOrder(tenant.id, customer.id, order.id);
      }
      if (order.status !== OrderStatus.SHIPPED) {
        throw new ConflictException({
          code: 'ORDER_NOT_SHIPPED',
          message: '订单发货后才能确认收货',
        });
      }
      await this.prisma.order.updateMany({
        where: {
          id: order.id,
          tenantId: tenant.id,
          customerId: customer.id,
          status: OrderStatus.SHIPPED,
        },
        data: { status: OrderStatus.COMPLETED, completedAt: new Date() },
      });
      await this.writeCustomerAudit(
        tenant.id,
        customer.id,
        'STOREFRONT_ORDER_COMPLETED',
        order.id,
        { orderNo: order.orderNo },
      );
      return this.presentCustomerOrder(tenant.id, customer.id, order.id);
    });
  }

  async shipOrder(
    actor: AuthenticatedUser,
    orderId: string,
    input: ShipOrderDto,
    photos: UploadedImage[] = [],
  ) {
    try {
      if (!photos.length) {
        throw new BadRequestException('请至少上传一张发货照片');
      }
      await Promise.all(photos.map((photo) => this.validateShippingPhoto(photo)));
      return await this.prisma.withTenant(actor.tenantId, async () => {
        const order = await this.prisma.order.findFirst({
          where: {
            id: orderId,
            tenantId: actor.tenantId,
            source: 'STOREFRONT',
          },
        });
        if (!order) throw new NotFoundException('Order not found');
        if (order.status !== OrderStatus.PAID) {
          throw new ConflictException({
            code: 'ORDER_NOT_SHIPPABLE',
            message: '仅已支付且未发货的订单可以发货',
          });
        }
        const updated = await this.prisma.order.updateMany({
          where: {
            id: order.id,
            tenantId: actor.tenantId,
            status: OrderStatus.PAID,
          },
          data: {
            status: OrderStatus.SHIPPED,
            shippingCarrier: input.carrier,
            shippingTrackingNo: input.trackingNo,
            shippingPhotoKeys: photos.map((photo) => photo.filename),
            logisticsSummary: `${input.carrier} ${input.trackingNo}`,
            shippedAt: new Date(),
          },
        });
        if (updated.count !== 1) {
          throw new ConflictException({
            code: 'ORDER_NOT_SHIPPABLE',
            message: '订单状态已发生变化，请刷新后重试',
          });
        }
        await this.writeAdminAudit(actor, 'STOREFRONT_ORDER_SHIPPED', order.id, {
          carrier: input.carrier,
          trackingNo: input.trackingNo,
          photoCount: photos.length,
        });
        return this.loadAdminOrder(actor.tenantId, order.id);
      });
    } catch (error) {
      await Promise.all(photos.map((photo) => this.removeUploadedFile(photo.path)));
      throw error;
    }
  }

  async openShippingPhoto(
    actor: AuthenticatedUser,
    orderId: string,
    photoKey: string,
  ) {
    return this.prisma.withTenant(actor.tenantId, async () => {
      const order = await this.prisma.order.findFirst({
        where: {
          id: orderId,
          tenantId: actor.tenantId,
          source: 'STOREFRONT',
          shippingPhotoKeys: { has: photoKey },
        },
        select: { id: true },
      });
      if (!order) throw new NotFoundException('Shipping photo not found');
      const root = resolve(process.cwd(), process.env.UPLOAD_DIR ?? 'uploads');
      const path = resolve(root, photoKey);
      if (!path.startsWith(`${root}/`)) {
        throw new NotFoundException('Shipping photo not found');
      }
      try {
        await fs.access(path);
      } catch {
        throw new NotFoundException('Shipping photo not found');
      }
      const mimeType =
        extname(path).toLowerCase() === '.png'
          ? 'image/png'
          : extname(path).toLowerCase() === '.webp'
            ? 'image/webp'
            : 'image/jpeg';
      return { stream: createReadStream(path), mimeType };
    });
  }

  private async validateShippingPhoto(photo: UploadedImage) {
    if (
      photo.size <= 0 ||
      photo.size > MAX_IMAGE_BYTES ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(photo.mimetype)
    ) {
      throw new BadRequestException('发货照片仅支持 5 MB 以内的 JPEG、PNG 或 WebP 图片');
    }
    const buffer = await fs.readFile(photo.path);
    const valid =
      (photo.mimetype === 'image/jpeg' &&
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff) ||
      (photo.mimetype === 'image/png' &&
        buffer.subarray(0, 8).equals(
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        )) ||
      (photo.mimetype === 'image/webp' &&
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP');
    if (!valid) {
      throw new BadRequestException('发货照片内容与文件格式不符');
    }
  }

  private async removeUploadedFile(path: string) {
    try {
      await fs.unlink(path);
    } catch {
      // Ignore missing temporary files.
    }
  }

  async completeOrder(actor: AuthenticatedUser, orderId: string) {
    return this.prisma.withTenant(actor.tenantId, async () => {
      const order = await this.findStorefrontOrderForAdmin(
        actor.tenantId,
        orderId,
      );
      if (order.status === OrderStatus.COMPLETED) {
        return this.loadAdminOrder(actor.tenantId, order.id);
      }
      if (order.status !== OrderStatus.SHIPPED) {
        throw new ConflictException({
          code: 'ORDER_NOT_COMPLETABLE',
          message: '仅已发货订单可以标记完成',
        });
      }
      await this.prisma.order.updateMany({
        where: {
          id: order.id,
          tenantId: actor.tenantId,
          status: OrderStatus.SHIPPED,
        },
        data: { status: OrderStatus.COMPLETED, completedAt: new Date() },
      });
      await this.writeAdminAudit(
        actor,
        'STOREFRONT_ORDER_COMPLETED',
        order.id,
        { orderNo: order.orderNo },
      );
      return this.loadAdminOrder(actor.tenantId, order.id);
    });
  }

  async refundOrder(actor: AuthenticatedUser, orderId: string) {
    return this.prisma.withTenant(actor.tenantId, async () => {
      const order = await this.findStorefrontOrderForAdmin(
        actor.tenantId,
        orderId,
      );
      if (order.status === OrderStatus.REFUNDED) {
        return this.loadAdminOrder(actor.tenantId, order.id);
      }
      if (
        order.status !== OrderStatus.PAID &&
        order.status !== OrderStatus.SHIPPED &&
        order.status !== OrderStatus.COMPLETED &&
        order.status !== OrderStatus.CANCELLED
      ) {
        throw new ConflictException({
          code: 'ORDER_NOT_REFUNDABLE',
          message: '当前订单状态不可退款',
        });
      }
      const payment = await this.prisma.payment.findFirst({
        where: {
          tenantId: actor.tenantId,
          orderId: order.id,
          status: PaymentStatus.PAID,
        },
        orderBy: { createdAt: 'desc' },
      });
      if (!payment) {
        throw new ConflictException({
          code: 'PAYMENT_NOT_FOUND',
          message: '未找到已支付记录，无法退款',
        });
      }
      if (
        order.status === OrderStatus.CANCELLED &&
        payment.status !== PaymentStatus.PAID
      ) {
        throw new ConflictException({
          code: 'ORDER_NOT_REFUNDABLE',
          message: '已取消订单没有成功收款记录，无法退款',
        });
      }
      const refund = await this.paymentGateway.refundPayment({
        providerPaymentId: payment.providerPaymentId,
        orderNo: order.orderNo,
        amount: payment.amount.toFixed(2),
        currency: payment.currency,
      });
      await this.prisma.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.PAID },
        data: { status: PaymentStatus.REFUNDED, refundedAt: refund.refundedAt },
      });
      await this.prisma.order.updateMany({
        where: { id: order.id, tenantId: actor.tenantId },
        data: { status: OrderStatus.REFUNDED },
      });
      await this.writeAdminAudit(actor, 'STOREFRONT_ORDER_REFUNDED', order.id, {
        paymentId: payment.id,
        amount: payment.amount.toFixed(2),
      });
      return this.loadAdminOrder(actor.tenantId, order.id);
    });
  }

  async releaseExpiredStockReservations(now = new Date()) {
    const expired = await this.prisma.order.findMany({
      where: {
        source: 'STOREFRONT',
        status: OrderStatus.PENDING_PAYMENT,
        stockReservedAt: { not: null },
        stockReleasedAt: null,
        stockReservationExpiresAt: { lte: now },
      },
      select: { id: true, tenantId: true },
      orderBy: { stockReservationExpiresAt: 'asc' },
      take: 500,
    });
    let released = 0;
    for (const candidate of expired) {
      const didRelease = await this.prisma.withTenant(
        candidate.tenantId,
        () => this.expireStockReservation(candidate.tenantId, candidate.id, now),
      );
      if (didRelease) released += 1;
    }
    return { released };
  }

  private isReservationExpired(
    order: {
      stockReservedAt: Date | null;
      stockReleasedAt: Date | null;
      stockReservationExpiresAt: Date | null;
    },
    now = new Date(),
  ) {
    return (
      order.stockReservedAt !== null &&
      order.stockReleasedAt === null &&
      order.stockReservationExpiresAt !== null &&
      order.stockReservationExpiresAt.getTime() <= now.getTime()
    );
  }

  private async expireStockReservation(
    tenantId: string,
    orderId: string,
    now = new Date(),
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId, source: 'STOREFRONT' },
      select: {
        id: true,
        orderNo: true,
        status: true,
        stockReservedAt: true,
        stockReleasedAt: true,
        stockReservationExpiresAt: true,
      },
    });
    if (
      !order ||
      order.status !== OrderStatus.PENDING_PAYMENT ||
      order.stockReservedAt === null ||
      order.stockReleasedAt !== null ||
      order.stockReservationExpiresAt === null ||
      order.stockReservationExpiresAt.getTime() > now.getTime()
    ) {
      return false;
    }
    const claimed = await this.prisma.order.updateMany({
      where: {
        id: order.id,
        tenantId,
        source: 'STOREFRONT',
        status: OrderStatus.PENDING_PAYMENT,
        stockReservedAt: { not: null },
        stockReleasedAt: null,
        stockReservationExpiresAt: { lte: now },
      },
      data: {
        status: OrderStatus.CANCELLED,
        stockReleasedAt: now,
      },
    });
    if (claimed.count !== 1) return false;
    await this.restoreReservedStock(tenantId, order.id);
    await this.prisma.payment.updateMany({
      where: {
        tenantId,
        orderId: order.id,
        status: PaymentStatus.PENDING,
      },
      data: { status: PaymentStatus.CANCELLED },
    });
    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorId: 'system',
        actorType: 'SYSTEM',
        action: 'STOREFRONT_ORDER_EXPIRED',
        entityType: 'ORDER',
        entityId: order.id,
        metadata: { orderNo: order.orderNo },
      },
    });
    return true;
  }

  private async restoreReservedStock(tenantId: string, orderId: string) {
    const items = await this.prisma.orderItem.findMany({
      where: {
        tenantId,
        orderId,
        productId: { not: null },
        quantity: { gt: 0 },
      },
      select: { productId: true, quantity: true },
    });
    const quantities = new Map<string, number>();
    for (const item of items) {
      if (!item.productId) continue;
      quantities.set(
        item.productId,
        (quantities.get(item.productId) ?? 0) + item.quantity,
      );
    }
    const ordered = [...quantities.entries()].sort(([a], [b]) =>
      a.localeCompare(b),
    );
    for (const [productId, quantity] of ordered) {
      await this.prisma.product.updateMany({
        where: { tenantId, id: productId },
        data: { stock: { increment: quantity } },
      });
    }
  }

  private async requireTenantCustomer(
    tenantRef: string,
    customer: AuthenticatedCustomer,
  ): Promise<TenantRef> {
    const trimmed = tenantRef.trim();
    if (!trimmed || trimmed.length > 100) {
      throw new NotFoundException('Storefront not found');
    }
    const tenant = await this.prisma.tenant.findFirst({
      where: {
        status: TenantStatus.ACTIVE,
        OR: [{ id: trimmed }, { slug: trimmed }],
      },
      select: { id: true, name: true, slug: true },
    });
    if (!tenant) throw new NotFoundException('Storefront not found');
    if (tenant.id !== customer.tenantId) {
      throw new ForbiddenException({
        code: 'STORE_ACCESS_DENIED',
        message: '当前登录账户不属于该品牌商城',
      });
    }
    return tenant;
  }

  private defaultSetting(): CommerceSetting {
    return {
      onlineSalesEnabled: false,
      onlineSalesApprovalRef: null,
      onlineSalesMarket: null,
      shippingFee: DEFAULT_SHIPPING_FEE,
      freeShippingThreshold: DEFAULT_FREE_SHIPPING_THRESHOLD,
      shippingNotice: DEFAULT_SHIPPING_NOTICE,
    };
  }

  private async requireCheckoutEnabled(tenant: TenantRef) {
    const stored = await this.prisma.storefrontSetting.findUnique({
      where: { tenantId: tenant.id },
    });
    const setting: CommerceSetting = stored ?? this.defaultSetting();
    const state = resolveOnlineSalesState({
      enabled: setting.onlineSalesEnabled,
      approvalRef: setting.onlineSalesApprovalRef,
      market: setting.onlineSalesMarket,
      runtimeFlag: this.config.get<string>('STOREFRONT_ONLINE_SALES_ENABLED'),
    });
    if (this.learningModeEnabled()) {
      return {
        setting,
        state: {
          enabled: true,
          checkoutAvailable: true,
          reason: '本地个人学习模式：仅使用模拟付款，不会真实扣款。',
        },
      };
    }
    if (!state.checkoutAvailable) {
      throw new ConflictException({
        code: 'ONLINE_SALES_DISABLED',
        message: state.reason,
      });
    }
    return { setting, state };
  }

  private productBlockReason(product: CartProduct): string | null {
    if (!product.onlineSaleEligible && !this.learningModeEnabled()) {
      return '商品尚未获准线上销售，请联系客服咨询';
    }
    if (!product.isActive || !product.category.isActive) {
      return '商品已下架或所属分类已停用';
    }
    if (product.referencePrice === null) {
      return '该商品仅支持咨询，暂不可在线购买';
    }
    if (product.availability === ProductAvailability.SOLD_OUT) {
      return '商品已售罄';
    }
    if (product.availability === ProductAvailability.INQUIRY) {
      return '该商品仅支持咨询，暂不可在线购买';
    }
    return null;
  }

  private stockBlockReason(product: CartProduct, quantity: number) {
    if (product.stock <= 0) return '商品已无库存';
    if (product.stock < quantity) {
      return `库存不足：需要 ${quantity} 件，当前可用 ${product.stock} 件，请减少数量或移除商品`;
    }
    return null;
  }

  private unavailableReason(product: CartProduct, quantity = 1): string | null {
    return (
      this.productBlockReason(product) ??
      this.stockBlockReason(product, quantity)
    );
  }

  private calculateShippingFee(
    subtotal: Prisma.Decimal,
    setting: CommerceSetting,
  ) {
    if (subtotal.lte(0)) return new Prisma.Decimal(0);
    if (
      setting.freeShippingThreshold !== null &&
      subtotal.gte(setting.freeShippingThreshold)
    ) {
      return new Prisma.Decimal(0);
    }
    return setting.shippingFee;
  }

  private presentProduct(product: CartProduct) {
    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      subtitle: product.subtitle,
      spec: product.spec,
      brand: product.brand,
      imageUrl: product.imageUrl,
      referencePrice: product.referencePrice,
      currency: product.currency,
      availability: product.availability,
      onlineSaleEligible: product.onlineSaleEligible,
      stock: product.stock,
      category: {
        id: product.category.id,
        name: product.category.name,
        slug: product.category.slug,
        icon: product.category.icon,
      },
    };
  }

  private presentCartRows(rows: CartRow[], setting: CommerceSetting) {
    const items = rows.map((row) => {
      const reason = this.unavailableReason(row.product, row.quantity);
      const unitAmount = row.product.referencePrice;
      const lineTotal =
        unitAmount === null
          ? new Prisma.Decimal(0)
          : unitAmount.mul(row.quantity);
      return {
        productId: row.productId,
        quantity: row.quantity,
        unitAmount,
        lineTotal,
        available: reason === null,
        unavailableReason: reason,
        product: this.presentProduct(row.product),
      };
    });
    const subtotal = items.reduce(
      (sum, item) =>
        item.available && item.unitAmount !== null
          ? sum.add(item.unitAmount.mul(item.quantity))
          : sum,
      new Prisma.Decimal(0),
    );
    const currency = items[0]?.product.currency ?? 'CNY';
    const shippingFee = this.calculateShippingFee(subtotal, setting);
    const total = subtotal.add(shippingFee);
    const threshold = setting.freeShippingThreshold;
    const freeShippingRemaining =
      threshold !== null && subtotal.gt(0) && subtotal.lt(threshold)
        ? threshold.sub(subtotal)
        : null;
    return {
      items,
      itemCount: rows.reduce((sum, row) => sum + row.quantity, 0),
      currency,
      subtotal,
      shippingFee,
      total,
      freeShippingThreshold: threshold,
      freeShippingRemaining,
      shippingNotice: setting.shippingNotice,
      checkoutAvailable: true,
    };
  }

  private async buildCart(
    tenantId: string,
    customerId: string,
    setting: CommerceSetting,
  ) {
    const rows = await this.prisma.cartItem.findMany({
      where: { tenantId, customerId },
      include: { product: { include: { category: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return this.presentCartRows(rows, setting);
  }

  private presentPayment(payment: {
    id: string;
    orderId: string;
    provider: PaymentProvider;
    status: PaymentStatus;
    amount: Prisma.Decimal;
    currency: string;
    failureReason: string | null;
    paidAt: Date | null;
    refundedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: payment.id,
      orderId: payment.orderId,
      provider: payment.provider,
      status: payment.status,
      amount: payment.amount,
      currency: payment.currency,
      failureReason: payment.failureReason,
      paidAt: payment.paidAt,
      refundedAt: payment.refundedAt,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    };
  }

  private async presentCustomerOrder(
    tenantId: string,
    customerId: string,
    orderId: string,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId, customerId, source: 'STOREFRONT' },
      select: customerOrderSelect,
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  private async findStorefrontOrderForAdmin(tenantId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId, source: 'STOREFRONT' },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  private async loadAdminOrder(tenantId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId, source: 'STOREFRONT' },
      include: adminOrderInclude,
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  private async writeCustomerAudit(
    tenantId: string,
    customerId: string,
    action: string,
    orderId: string,
    metadata: Prisma.InputJsonObject,
  ) {
    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorId: customerId,
        actorType: 'CUSTOMER',
        action,
        entityType: 'ORDER',
        entityId: orderId,
        metadata,
      },
    });
  }

  private async writeAdminAudit(
    actor: AuthenticatedUser,
    action: string,
    orderId: string,
    metadata: Prisma.InputJsonObject,
  ) {
    await this.prisma.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorId: actor.id,
        actorType: 'USER',
        actorRole: actor.role,
        action,
        entityType: 'ORDER',
        entityId: orderId,
        metadata,
      },
    });
  }
}
