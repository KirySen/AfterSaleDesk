import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  CustomerStatus,
  OrderStatus,
  PaymentStatus,
  ProductAvailability,
  TenantStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { hash } from 'bcryptjs';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/common/database/prisma.service';
import { StorefrontCommerceService } from '../src/modules/storefront/storefront-commerce.service';
import { ApiExceptionFilter } from '../src/common/filters/api-exception.filter';

jest.setTimeout(30000);

describe('storefront cart, order, mock payment and fulfillment (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tenantId: string;
  let otherTenantId: string;
  let tenantSlug: string;
  let otherTenantSlug: string;
  let customerId: string;
  let otherCustomerId: string;
  let customerToken: string;
  let adminToken: string;
  let agentToken: string;
  let categoryId: string;
  let productAId: string;
  let productBId: string;
  let soldOutProductId: string;
  let inquiryProductId: string;
  let otherTenantProductId: string;
  let orderId: string;
  let paymentId: string;

  const suffix = randomUUID().slice(0, 8);
  const password = 'E2E-commerce-password-2026';
  const customerPhone = `+1888${Date.now().toString().slice(-7)}`;
  const otherCustomerPhone = `+1999${Date.now().toString().slice(-7)}`;
  const shipping = {
    shippingName: '测试收货人',
    shippingPhone: '+15555550123',
    shippingAddress: '上海市浦东新区测试路 100 号 8 室',
  };

  beforeAll(async () => {
    process.env.SLA_QUEUE_ENABLED = 'false';
    process.env.STOREFRONT_ONLINE_SALES_ENABLED = 'true';
    process.env.PAYMENT_DRIVER = 'mock';
    process.env.STOREFRONT_STOCK_RELEASE_INTERVAL_MS = '0';
    await ConfigModule.forRoot({ isGlobal: true });
    const testDatabaseUrl = process.env.TEST_DATABASE_URL;
    if (!testDatabaseUrl) {
      throw new Error(
        'TEST_DATABASE_URL is required. Use the isolated db-test Compose service.',
      );
    }
    if (!testDatabaseUrl.includes('aftersale_test')) {
      throw new Error(
        'E2E tests only run against a database named aftersale_test.',
      );
    }
    process.env.DATABASE_URL = testDatabaseUrl;
    process.env.JWT_ACCESS_SECRET ??=
      'test-only-secret-that-is-long-enough-for-jwt-signing';
    process.env.UPLOAD_DIR ??= '/tmp/aftersale-e2e-commerce-uploads';

    const { AppModule } = await import('../src/app.module');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.listen(0);
    prisma = app.get(PrismaService);

    tenantSlug = `e2e-commerce-${suffix}`;
    otherTenantSlug = `e2e-commerce-other-${suffix}`;
    const tenant = await prisma.tenant.create({
      data: { name: 'E2E Commerce Store', slug: tenantSlug, status: TenantStatus.ACTIVE },
    });
    tenantId = tenant.id;
    const otherTenant = await prisma.tenant.create({
      data: {
        name: 'E2E Commerce Other',
        slug: otherTenantSlug,
        status: TenantStatus.ACTIVE,
      },
    });
    otherTenantId = otherTenant.id;

    await prisma.storefrontSetting.create({
      data: {
        tenantId,
        brandName: 'E2E Commerce Store',
        onlineSalesEnabled: true,
        onlineSalesApprovalRef: 'E2E-LEGAL-2026',
        onlineSalesMarket: '测试市场',
        shippingFee: 10,
        freeShippingThreshold: 100,
        shippingNotice: '测试配送：付款后 24 小时内发货',
      },
    });

    const passwordHash = await hash(password, 10);
    const [adminHash, agentHash] = await Promise.all([
      hash(password, 10),
      hash(password, 10),
    ]);
    const admin = await prisma.user.create({
      data: {
        tenantId,
        email: `admin-commerce-${suffix}@example.test`,
        passwordHash: adminHash,
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      },
    });
    const agent = await prisma.user.create({
      data: {
        tenantId,
        email: `agent-commerce-${suffix}@example.test`,
        passwordHash: agentHash,
        role: UserRole.AGENT,
        status: UserStatus.ACTIVE,
      },
    });
    const customer = await prisma.customer.create({
      data: {
        tenantId,
        name: 'E2E 商城消费者',
        phone: customerPhone,
        email: `customer-commerce-${suffix}@example.test`,
        emailVerifiedAt: new Date(),
        passwordHash,
        status: CustomerStatus.ACTIVE,
      },
    });
    customerId = customer.id;
    const otherCustomer = await prisma.customer.create({
      data: {
        tenantId: otherTenantId,
        name: 'Other Tenant Consumer',
        phone: otherCustomerPhone,
        passwordHash,
        status: CustomerStatus.ACTIVE,
      },
    });
    otherCustomerId = otherCustomer.id;
    await prisma.user.create({
      data: {
        tenantId: otherTenantId,
        email: `other-admin-commerce-${suffix}@example.test`,
        passwordHash: adminHash,
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      },
    });

    const category = await prisma.productCategory.create({
      data: { tenantId, name: '在线商品', slug: `online-${suffix}` },
    });
    categoryId = category.id;
    const otherCategory = await prisma.productCategory.create({
      data: { tenantId: otherTenantId, name: '跨租户分类', slug: 'cross-category' },
    });
    const productA = await prisma.product.create({
      data: {
        tenantId,
        categoryId,
        name: '在线商品 A',
        slug: `product-a-${suffix}`,
        description: '可在线购买 A',
        referencePrice: 30,
        onlineSaleEligible: true,
        stock: 100,
        availability: ProductAvailability.IN_STOCK,
      },
    });
    productAId = productA.id;
    const productB = await prisma.product.create({
      data: {
        tenantId,
        categoryId,
        name: '预售商品 B',
        slug: `product-b-${suffix}`,
        description: '可预购 B',
        referencePrice: 80,
        onlineSaleEligible: true,
        stock: 10,
        availability: ProductAvailability.PREORDER,
      },
    });
    productBId = productB.id;
    const soldOut = await prisma.product.create({
      data: {
        tenantId,
        categoryId,
        name: '售罄商品',
        slug: `sold-out-${suffix}`,
        description: '售罄',
        referencePrice: 20,
        availability: ProductAvailability.SOLD_OUT,
      },
    });
    soldOutProductId = soldOut.id;
    const inquiry = await prisma.product.create({
      data: {
        tenantId,
        categoryId,
        name: '仅咨询商品',
        slug: `inquiry-${suffix}`,
        description: '需咨询',
        referencePrice: 20,
        availability: ProductAvailability.INQUIRY,
      },
    });
    inquiryProductId = inquiry.id;
    const cross = await prisma.product.create({
      data: {
        tenantId: otherTenantId,
        categoryId: otherCategory.id,
        name: '其他租户商品',
        slug: `other-product-${suffix}`,
        description: '跨租户',
        referencePrice: 15,
      },
    });
    otherTenantProductId = cross.id;

    const [customerLogin, adminLogin, agentLogin] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/customer/auth/login')
        .send({ phone: customerPhone, password })
        .expect(200),
      request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ tenantId, email: admin.email, password })
        .expect(200),
      request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ tenantId, email: agent.email, password })
        .expect(200),
    ]);
    customerToken = customerLogin.body.accessToken;
    adminToken = adminLogin.body.accessToken;
    agentToken = agentLogin.body.accessToken;
  });

  afterAll(async () => {
    if (prisma && tenantId && otherTenantId) {
      const tenants = { in: [tenantId, otherTenantId] };
      await prisma.auditLog.deleteMany({ where: { tenantId: tenants } });
      await prisma.payment.deleteMany({ where: { tenantId: tenants } });
      await prisma.cartItem.deleteMany({ where: { tenantId: tenants } });
      await prisma.customerFavorite.deleteMany({ where: { tenantId: tenants } });
      await prisma.order.deleteMany({ where: { tenantId: tenants } });
      await prisma.customer.deleteMany({ where: { tenantId: tenants } });
      await prisma.product.deleteMany({ where: { tenantId: tenants } });
      await prisma.productCategory.deleteMany({ where: { tenantId: tenants } });
      await prisma.storefrontSetting.deleteMany({ where: { tenantId: tenants } });
      await prisma.user.deleteMany({ where: { tenantId: tenants } });
      await prisma.tenant.deleteMany({
        where: { id: { in: [tenantId, otherTenantId] } },
      });
    }
    await app?.close();
  });

  it('opens storefront checkout state and exposes shipping settings to admin', async () => {
    const home = await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/home`)
      .expect(200);
    expect(home.body.onlineSales).toMatchObject({
      enabled: true,
      checkoutAvailable: true,
    });
    expect(home.body.settings).toMatchObject({
      shippingNotice: '测试配送：付款后 24 小时内发货',
    });
    expect(JSON.stringify(home.body)).not.toContain('E2E-LEGAL-2026');

    const patched = await request(app.getHttpServer())
      .patch('/api/v1/storefront-admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        shippingFee: 10,
        freeShippingThreshold: 100,
        shippingNotice: '测试配送：付款后 24 小时内发货',
      })
      .expect(200);
    expect(patched.body).toMatchObject({
      shippingFee: '10',
      freeShippingThreshold: '100',
      shippingNotice: '测试配送：付款后 24 小时内发货',
      onlineSales: { checkoutAvailable: true },
    });
  });

  it('manages cart quantities, shipping threshold and rejects unpurchasable products', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/customer/cart`)
      .expect(401);

    let cart = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/cart/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: productAId, quantity: 2 })
      .expect(200);
    expect(cart.body).toMatchObject({
      itemCount: 2,
      currency: 'CNY',
      subtotal: '60',
      shippingFee: '10',
      total: '70',
      freeShippingRemaining: '40',
      checkoutAvailable: true,
    });

    cart = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/cart/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: productBId, quantity: 1 })
      .expect(200);
    expect(cart.body).toMatchObject({
      itemCount: 3,
      subtotal: '140',
      shippingFee: '0',
      total: '140',
      freeShippingRemaining: null,
    });

    cart = await request(app.getHttpServer())
      .patch(
        `/api/v1/storefront/${tenantSlug}/customer/cart/items/${productAId}`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ quantity: 1 })
      .expect(200);
    expect(cart.body).toMatchObject({ itemCount: 2, subtotal: '110', shippingFee: '0' });

    cart = await request(app.getHttpServer())
      .delete(
        `/api/v1/storefront/${tenantSlug}/customer/cart/items/${productBId}`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(cart.body).toMatchObject({
      itemCount: 1,
      subtotal: '30',
      shippingFee: '10',
      total: '40',
      freeShippingRemaining: '70',
    });

    const soldOut = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/cart/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: soldOutProductId, quantity: 1 })
      .expect(400);
    expect(soldOut.body).toMatchObject({ code: 'PRODUCT_NOT_PURCHASABLE' });

    const inquiry = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/cart/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: inquiryProductId, quantity: 1 })
      .expect(400);
    expect(inquiry.body).toMatchObject({ code: 'PRODUCT_NOT_PURCHASABLE' });

    const crossTenantProduct = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/cart/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: otherTenantProductId, quantity: 1 })
      .expect(404);
    expect(crossTenantProduct.body.statusCode).toBe(404);
  });

  it('checks stock on every cart quantity change and lets a user decrease an over-stock item', async () => {
    const cartProduct = await prisma.product.create({
      data: {
        tenantId,
        categoryId,
        name: '购物车库存校验商品',
        slug: `cart-stock-${suffix}`,
        description: '逐次校验库存测试',
        referencePrice: 12,
        onlineSaleEligible: true,
        stock: 5,
        availability: ProductAvailability.IN_STOCK,
      },
    });
    const cartUrl = `/api/v1/storefront/${tenantSlug}/customer/cart`;
    const itemUrl = `${cartUrl}/items/${cartProduct.id}`;
    await request(app.getHttpServer())
      .delete(cartUrl)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);

    let cart = await request(app.getHttpServer())
      .post(`${cartUrl}/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: cartProduct.id, quantity: 4 })
      .expect(200);
    expect(cart.body.items).toEqual([
      expect.objectContaining({ productId: cartProduct.id, quantity: 4, available: true }),
    ]);

    const rejectedIncrease = await request(app.getHttpServer())
      .patch(itemUrl)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ quantity: 6 })
      .expect(409);
    expect(rejectedIncrease.body).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      message: expect.stringContaining('当前可用 5 件'),
      details: {
        items: [
          {
            productId: cartProduct.id,
            name: '购物车库存校验商品',
            requested: 6,
            available: 5,
          },
        ],
      },
    });

    await prisma.product.update({
      where: { id: cartProduct.id },
      data: { stock: 2 },
    });
    const stillTooHigh = await request(app.getHttpServer())
      .patch(itemUrl)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ quantity: 5 })
      .expect(409);
    expect(stillTooHigh.body.message).toContain('当前可用 2 件');

    // Decreasing an already over-stock item is allowed even while the new
    // quantity remains above stock, so the user can step back into range.
    cart = await request(app.getHttpServer())
      .patch(itemUrl)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ quantity: 3 })
      .expect(200);
    expect(cart.body.items[0]).toMatchObject({
      productId: cartProduct.id,
      quantity: 3,
      available: false,
      unavailableReason: expect.stringContaining('需要 3 件，当前可用 2 件'),
    });

    cart = await request(app.getHttpServer())
      .patch(itemUrl)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ quantity: 3 })
      .expect(200);
    expect(cart.body.items[0]).toMatchObject({ quantity: 3, available: false });

    cart = await request(app.getHttpServer())
      .patch(itemUrl)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ quantity: 2 })
      .expect(200);
    expect(cart.body.items[0]).toMatchObject({
      productId: cartProduct.id,
      quantity: 2,
      available: true,
      unavailableReason: null,
    });

    const rejectedAgain = await request(app.getHttpServer())
      .patch(itemUrl)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ quantity: 3 })
      .expect(409);
    expect(rejectedAgain.body.code).toBe('INSUFFICIENT_STOCK');

    cart = await request(app.getHttpServer())
      .patch(itemUrl)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ quantity: 1 })
      .expect(200);
    expect(cart.body.items[0]).toMatchObject({ quantity: 1, available: true });

    // Restore the cart expected by the subsequent checkout test.
    await request(app.getHttpServer())
      .delete(cartUrl)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .post(`${cartUrl}/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: productAId, quantity: 1 })
      .expect(200);
  });

  it('persists favorites in the logged-in customer account', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/customer/favorites`)
      .expect(401);

    const added = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/favorites`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ slug: `product-a-${suffix}` })
      .expect(200);
    expect(added.body).toMatchObject({
      slug: `product-a-${suffix}`,
      name: '在线商品 A',
      stock: 100,
    });

    const listed = await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/customer/favorites`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(listed.body.map((item: { slug: string }) => item.slug)).toEqual([
      `product-a-${suffix}`,
    ]);

    const stored = await prisma.withTenant(tenantId, () =>
      prisma.customerFavorite.findMany({
        where: { tenantId, productId: productAId },
        select: { customerId: true },
      }),
    );
    expect(stored).toEqual([{ customerId }]);

    const otherLogin = await request(app.getHttpServer())
      .post('/api/v1/customer/auth/login')
      .send({ phone: otherCustomerPhone, password })
      .expect(200);
    const otherList = await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/customer/favorites`)
      .set('Authorization', `Bearer ${otherLogin.body.accessToken}`)
      .expect(404);
    expect(otherList.body.message).toBe('Storefront not found');

    await request(app.getHttpServer())
      .delete(
        `/api/v1/storefront/${tenantSlug}/customer/favorites/product-a-${suffix}`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    const afterRemoval = await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/customer/favorites`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(afterRemoval.body).toEqual([]);
  });

  it('creates a pending-payment order with stock reserved, then pays, ships without deducting again, and refunds', async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/orders`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send(shipping)
      .expect(201);
    orderId = created.body.id;
    expect(created.body).toMatchObject({
      status: OrderStatus.PENDING_PAYMENT,
      source: 'STOREFRONT',
      subtotalAmount: '30',
      shippingFee: '10',
      amount: '40',
      currency: 'CNY',
      ...shipping,
    });
    expect(created.body.stockReservationExpiresAt).toBeTruthy();
    const expiresAt = new Date(
      created.body.stockReservationExpiresAt,
    ).getTime();
    expect(expiresAt).toBeGreaterThan(Date.now() + 14 * 60 * 1000);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 15 * 60 * 1000 + 5000);
    expect(created.body.items).toEqual([
      expect.objectContaining({
        sku: `product-a-${suffix}`,
        title: '在线商品 A',
        quantity: 1,
      }),
    ]);
    expect(created.body.payments).toEqual([]);

    const stockAfterOrder = await prisma.withTenant(tenantId, () =>
      prisma.product.findUniqueOrThrow({
        where: { id: productAId },
        select: { stock: true },
      }),
    );
    expect(stockAfterOrder.stock).toBe(99);

    const emptyCart = await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/customer/cart`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(emptyCart.body.items).toEqual([]);
    expect(emptyCart.body.total).toBe('0');

    await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/orders`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send(shipping)
      .expect(400);

    await prisma.product.update({
      where: { id: productAId },
      data: { onlineSaleEligible: false },
    });
    const ineligiblePayment = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${orderId}/payments`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(409);
    expect(ineligiblePayment.body).toMatchObject({
      code: 'PRODUCT_NOT_ONLINE_ELIGIBLE',
    });
    await prisma.product.update({
      where: { id: productAId },
      data: { onlineSaleEligible: true },
    });

    const paymentIntent = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${orderId}/payments`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    paymentId = paymentIntent.body.payment.id;
    expect(paymentIntent.body.gateway).toMatchObject({
      driver: 'mock',
      mode: 'mock',
    });
    expect(paymentIntent.body.payment.status).toBe(PaymentStatus.PENDING);

    const failed = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${orderId}/payments/${paymentId}/confirm`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ outcome: 'FAIL' })
      .expect(200);
    expect(failed.body).toMatchObject({
      success: false,
      code: 'PAYMENT_FAILED',
      payment: { status: PaymentStatus.FAILED },
      order: { status: OrderStatus.PENDING_PAYMENT },
    });

    const retryIntent = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${orderId}/payments`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    paymentId = retryIntent.body.payment.id;
    expect(paymentId).not.toBe(failed.body.payment.id);

    const paid = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${orderId}/payments/${paymentId}/confirm`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ outcome: 'SUCCESS' })
      .expect(200);
    expect(paid.body).toMatchObject({
      success: true,
      payment: { status: PaymentStatus.PAID },
      order: { status: OrderStatus.PAID, stockReservationExpiresAt: null },
    });
    expect(paid.body.payment.paidAt).toBeTruthy();

    const stockAfterPayment = await prisma.withTenant(tenantId, () =>
      prisma.product.findUniqueOrThrow({
        where: { id: productAId },
        select: { stock: true },
      }),
    );
    expect(stockAfterPayment.stock).toBe(99);

    const replay = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${orderId}/payments/${paymentId}/confirm`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ outcome: 'SUCCESS' })
      .expect(200);
    expect(replay.body.success).toBe(true);
    expect(replay.body.payment.status).toBe(PaymentStatus.PAID);

    const shippingPhoto = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/JkAAAAAASUVORK5CYII=',
      'base64',
    );
    const shipped = await request(app.getHttpServer())
      .post(`/api/v1/storefront-admin/orders/${orderId}/ship`)
      .set('Authorization', `Bearer ${agentToken}`)
      .field('carrier', '顺丰')
      .field('trackingNo', 'SF123456')
      .attach('photos', shippingPhoto, {
        filename: 'parcel.png',
        contentType: 'image/png',
      })
      .expect(200);
    expect(shipped.body).toMatchObject({
      status: OrderStatus.SHIPPED,
      shippingCarrier: '顺丰',
      shippingTrackingNo: 'SF123456',
      logisticsSummary: '顺丰 SF123456',
    });
    expect(shipped.body.shippingPhotoKeys).toHaveLength(1);
    expect(shipped.body.shippedAt).toBeTruthy();
    const stockAfterShip = await prisma.withTenant(tenantId, () =>
      prisma.product.findUniqueOrThrow({
        where: { id: productAId },
        select: { stock: true },
      }),
    );
    expect(stockAfterShip.stock).toBe(99);
    const shippingPhotoResponse = await request(app.getHttpServer())
      .get(
        `/api/v1/storefront-admin/orders/${orderId}/shipping-photos/${shipped.body.shippingPhotoKeys[0]}`,
      )
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(200);
    expect(shippingPhotoResponse.headers['content-type']).toContain(
      'image/png',
    );

    const customerOrders = await request(app.getHttpServer())
      .get('/api/v1/customer/orders?page=1&pageSize=20')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    const listed = customerOrders.body.items.find(
      (item: { id: string }) => item.id === orderId,
    );
    expect(listed).toMatchObject({
      status: OrderStatus.SHIPPED,
      shippingAddress: shipping.shippingAddress,
      shippingTrackingNo: 'SF123456',
    });
    expect(listed.payments[0].status).toBe(PaymentStatus.PAID);

    const received = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${orderId}/confirm-receipt`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(received.body).toMatchObject({ status: OrderStatus.COMPLETED });
    expect(received.body.completedAt).toBeTruthy();

    const refunded = await request(app.getHttpServer())
      .post(`/api/v1/storefront-admin/orders/${orderId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(refunded.body).toMatchObject({ status: OrderStatus.REFUNDED });
    expect(refunded.body.payments[0]).toMatchObject({
      status: PaymentStatus.REFUNDED,
    });

    const audits = await prisma.auditLog.findMany({
      where: { tenantId, entityType: 'ORDER' },
    });
    expect(audits.map((item) => item.action)).toEqual(
      expect.arrayContaining([
        'STOREFRONT_ORDER_CREATED',
        'STOREFRONT_PAYMENT_FAILED',
        'STOREFRONT_PAYMENT_SUCCEEDED',
        'STOREFRONT_ORDER_SHIPPED',
        'STOREFRONT_ORDER_COMPLETED',
        'STOREFRONT_ORDER_REFUNDED',
      ]),
    );
  });

  it('fails the whole order without reserving any stock or clearing the cart when one item is short', async () => {
    const lowStockId = `zzzz-low-stock-${suffix}`;
    await prisma.product.create({
      data: {
        id: lowStockId,
        tenantId,
        categoryId,
        name: '低库存商品',
        slug: `low-stock-${suffix}`,
        description: '库存不足测试',
        referencePrice: 10,
        onlineSaleEligible: true,
        stock: 5,
        availability: ProductAvailability.IN_STOCK,
      },
    });
    await request(app.getHttpServer())
      .delete(`/api/v1/storefront/${tenantSlug}/customer/cart`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/cart/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: productAId, quantity: 1 })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/cart/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: lowStockId, quantity: 2 })
      .expect(200);

    await prisma.product.update({
      where: { id: lowStockId },
      data: { stock: 1 },
    });
    const cartBefore = await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/customer/cart`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(
      cartBefore.body.items.find(
        (item: { productId: string }) => item.productId === lowStockId,
      ),
    ).toMatchObject({
      available: false,
      unavailableReason: expect.stringContaining('需要 2 件'),
    });
    const orderCountBefore = await prisma.order.count({
      where: { tenantId, source: 'STOREFRONT' },
    });

    const rejected = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/orders`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send(shipping)
      .expect(409);
    expect(rejected.body).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: {
        items: [
          {
            productId: lowStockId,
            name: '低库存商品',
            requested: 2,
            available: 1,
          },
        ],
      },
    });
    expect(rejected.body.message).toContain('低库存商品');
    expect(rejected.body.message).toContain('需要 2 件');
    expect(rejected.body.message).toContain('仅剩 1 件');
    expect(rejected.body.message).toContain('删除或减少');

    const orderCountAfter = await prisma.order.count({
      where: { tenantId, source: 'STOREFRONT' },
    });
    expect(orderCountAfter).toBe(orderCountBefore);
    const stocks = await prisma.withTenant(tenantId, () =>
      prisma.product.findMany({
        where: { id: { in: [productAId, lowStockId] } },
        select: { id: true, stock: true },
      }),
    );
    expect(
      Object.fromEntries(stocks.map((item) => [item.id, item.stock])),
    ).toEqual({ [productAId]: 99, [lowStockId]: 1 });
    const cartAfter = await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/customer/cart`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(
      cartAfter.body.items
        .map((item: { productId: string; quantity: number }) => [
          item.productId,
          item.quantity,
        ])
        .sort(),
    ).toEqual(
      [
        [productAId, 1],
        [lowStockId, 2],
      ].sort(),
    );
    await request(app.getHttpServer())
      .delete(`/api/v1/storefront/${tenantSlug}/customer/cart`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
  });

  it('prevents duplicate orders from concurrent checkout and releases reserved stock exactly once on cancellation', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/cart/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: productAId, quantity: 1 })
      .expect(200);

    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/storefront/${tenantSlug}/customer/orders`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send(shipping),
      request(app.getHttpServer())
        .post(`/api/v1/storefront/${tenantSlug}/customer/orders`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send(shipping),
    ]);
    const statuses = [first.status, second.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 400]);
    const createdOrder = first.status === 201 ? first.body : second.body;
    const rejected = first.status === 400 ? first.body : second.body;
    expect(['CART_EMPTY', 'CART_CHANGED']).toContain(rejected.code);
    expect(createdOrder.status).toBe(OrderStatus.PENDING_PAYMENT);

    const stockAfterCheckout = await prisma.withTenant(tenantId, () =>
      prisma.product.findUniqueOrThrow({
        where: { id: productAId },
        select: { stock: true },
      }),
    );
    expect(stockAfterCheckout.stock).toBe(98);

    const cancelled = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${createdOrder.id}/cancel`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(cancelled.body).toMatchObject({ status: OrderStatus.CANCELLED });
    expect(cancelled.body.payments).toEqual([]);
    const stockAfterCancel = await prisma.withTenant(tenantId, () =>
      prisma.product.findUniqueOrThrow({
        where: { id: productAId },
        select: { stock: true },
      }),
    );
    expect(stockAfterCancel.stock).toBe(99);

    const repeatedCancel = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${createdOrder.id}/cancel`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(repeatedCancel.body.status).toBe(OrderStatus.CANCELLED);
    const stockAfterRepeatedCancel = await prisma.withTenant(tenantId, () =>
      prisma.product.findUniqueOrThrow({
        where: { id: productAId },
        select: { stock: true },
      }),
    );
    expect(stockAfterRepeatedCancel.stock).toBe(99);

    const attempts = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${createdOrder.id}/payments`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(409);
    expect(attempts.body).toMatchObject({ code: 'ORDER_NOT_PAYABLE' });

    const secondOrderCount = await prisma.order.count({
      where: { tenantId, customerId, source: 'STOREFRONT' },
    });
    expect(secondOrderCount).toBeGreaterThanOrEqual(2);
  });

  it('serializes concurrent buyers for the last unit and releases expired reservations once', async () => {
    const contenderPhone = `+1777${Date.now().toString().slice(-7)}`;
    const contender = await prisma.customer.create({
      data: {
        tenantId,
        name: '并发抢购消费者',
        phone: contenderPhone,
        passwordHash: await hash(password, 10),
        status: CustomerStatus.ACTIVE,
      },
    });
    const contenderLogin = await request(app.getHttpServer())
      .post('/api/v1/customer/auth/login')
      .send({ phone: contenderPhone, password })
      .expect(200);
    const contenderToken = contenderLogin.body.accessToken;
    const lastStockProduct = await prisma.product.create({
      data: {
        tenantId,
        categoryId,
        name: '最后库存商品',
        slug: `last-stock-${suffix}`,
        description: '并发抢最后一件',
        referencePrice: 25,
        onlineSaleEligible: true,
        stock: 1,
        availability: ProductAvailability.IN_STOCK,
      },
    });
    for (const token of [customerToken, contenderToken]) {
      await request(app.getHttpServer())
        .delete(`/api/v1/storefront/${tenantSlug}/customer/cart`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      await request(app.getHttpServer())
        .post(`/api/v1/storefront/${tenantSlug}/customer/cart/items`)
        .set('Authorization', `Bearer ${token}`)
        .send({ productId: lastStockProduct.id, quantity: 1 })
        .expect(200);
    }

    const [buyerA, buyerB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/storefront/${tenantSlug}/customer/orders`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send(shipping),
      request(app.getHttpServer())
        .post(`/api/v1/storefront/${tenantSlug}/customer/orders`)
        .set('Authorization', `Bearer ${contenderToken}`)
        .send(shipping),
    ]);
    expect([buyerA.status, buyerB.status].sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    const winner = buyerA.status === 201 ? buyerA : buyerB;
    const loser = buyerA.status === 409 ? buyerA : buyerB;
    const winnerToken = buyerA.status === 201 ? customerToken : contenderToken;
    const loserToken =
      buyerA.status === 409 ? customerToken : contenderToken;
    expect(loser.body).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: {
        items: [
          {
            productId: lastStockProduct.id,
            name: '最后库存商品',
            requested: 1,
            available: 0,
          },
        ],
      },
    });
    expect(loser.body.message).toContain('最后库存商品');

    const stockAfterCompetition = await prisma.withTenant(tenantId, () =>
      prisma.product.findUniqueOrThrow({
        where: { id: lastStockProduct.id },
        select: { stock: true },
      }),
    );
    expect(stockAfterCompetition.stock).toBe(0);
    expect(
      await prisma.orderItem.count({
        where: { tenantId, productId: lastStockProduct.id },
      }),
    ).toBe(1);
    const loserCart = await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/customer/cart`)
      .set('Authorization', `Bearer ${loserToken}`)
      .expect(200);
    expect(loserCart.body.items).toEqual([
      expect.objectContaining({
        productId: lastStockProduct.id,
        quantity: 1,
      }),
    ]);

    await prisma.order.update({
      where: { id: winner.body.id },
      data: { stockReservationExpiresAt: new Date(Date.now() - 1000) },
    });
    const commerceService = app.get(StorefrontCommerceService);
    const released = await commerceService.releaseExpiredStockReservations(
      new Date(),
    );
    expect(released.released).toBeGreaterThanOrEqual(1);
    const expiredOrder = await prisma.withTenant(tenantId, () =>
      prisma.order.findUniqueOrThrow({
        where: { id: winner.body.id },
        select: { status: true, stockReleasedAt: true },
      }),
    );
    expect(expiredOrder.status).toBe(OrderStatus.CANCELLED);
    expect(expiredOrder.stockReleasedAt).toBeTruthy();
    const stockAfterExpiry = await prisma.withTenant(tenantId, () =>
      prisma.product.findUniqueOrThrow({
        where: { id: lastStockProduct.id },
        select: { stock: true },
      }),
    );
    expect(stockAfterExpiry.stock).toBe(1);

    const secondRelease = await commerceService.releaseExpiredStockReservations(
      new Date(),
    );
    expect(secondRelease.released).toBe(0);
    await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${winner.body.id}/cancel`,
      )
      .set('Authorization', `Bearer ${winnerToken}`)
      .expect(200);
    const stockAfterLateCancel = await prisma.withTenant(tenantId, () =>
      prisma.product.findUniqueOrThrow({
        where: { id: lastStockProduct.id },
        select: { stock: true },
      }),
    );
    expect(stockAfterLateCancel.stock).toBe(1);

    await request(app.getHttpServer())
      .delete(`/api/v1/storefront/${tenantSlug}/customer/cart`)
      .set('Authorization', `Bearer ${loserToken}`)
      .expect(200);
    expect(contender.status).toBe(CustomerStatus.ACTIVE);
  });

  it('rejects creating or confirming payment after the reservation expiry and restores stock once', async () => {
    const expiryProduct = await prisma.product.create({
      data: {
        tenantId,
        categoryId,
        name: '限时支付商品',
        slug: `expiry-product-${suffix}`,
        description: '支付超时释放测试',
        referencePrice: 18,
        onlineSaleEligible: true,
        stock: 3,
        availability: ProductAvailability.IN_STOCK,
      },
    });
    const commerceService = app.get(StorefrontCommerceService);

    await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/cart/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: expiryProduct.id, quantity: 2 })
      .expect(200);
    const firstOrder = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/orders`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send(shipping)
      .expect(201);
    const intent = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${firstOrder.body.id}/payments`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);

    await prisma.order.update({
      where: { id: firstOrder.body.id },
      data: { stockReservationExpiresAt: new Date(Date.now() - 1000) },
    });
    const expiredConfirm = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${firstOrder.body.id}/payments/${intent.body.payment.id}/confirm`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ outcome: 'SUCCESS' })
      .expect(409);
    expect(expiredConfirm.body).toMatchObject({ code: 'ORDER_EXPIRED' });

    const rejectedState = await prisma.withTenant(tenantId, async () => ({
      order: await prisma.order.findUniqueOrThrow({
        where: { id: firstOrder.body.id },
        select: { status: true },
      }),
      payment: await prisma.payment.findUniqueOrThrow({
        where: { id: intent.body.payment.id },
        select: { status: true },
      }),
      product: await prisma.product.findUniqueOrThrow({
        where: { id: expiryProduct.id },
        select: { stock: true },
      }),
    }));
    expect(rejectedState.order.status).toBe(OrderStatus.PENDING_PAYMENT);
    expect(rejectedState.payment.status).toBe(PaymentStatus.PENDING);
    expect(rejectedState.product.stock).toBe(1);

    const releasedFirst = await commerceService.releaseExpiredStockReservations(
      new Date(),
    );
    expect(releasedFirst.released).toBeGreaterThanOrEqual(1);
    const firstState = await prisma.withTenant(tenantId, async () => ({
      order: await prisma.order.findUniqueOrThrow({
        where: { id: firstOrder.body.id },
        select: { status: true },
      }),
      payment: await prisma.payment.findUniqueOrThrow({
        where: { id: intent.body.payment.id },
        select: { status: true },
      }),
      product: await prisma.product.findUniqueOrThrow({
        where: { id: expiryProduct.id },
        select: { stock: true },
      }),
    }));
    expect(firstState.order.status).toBe(OrderStatus.CANCELLED);
    expect(firstState.payment.status).toBe(PaymentStatus.CANCELLED);
    expect(firstState.product.stock).toBe(3);
    await commerceService.releaseExpiredStockReservations(new Date());
    const stockAfterManualRelease = await prisma.withTenant(tenantId, () =>
      prisma.product.findUniqueOrThrow({
        where: { id: expiryProduct.id },
        select: { stock: true },
      }),
    );
    expect(stockAfterManualRelease.stock).toBe(3);

    await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/cart/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: expiryProduct.id, quantity: 2 })
      .expect(200);
    const secondOrder = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/orders`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send(shipping)
      .expect(201);
    await prisma.order.update({
      where: { id: secondOrder.body.id },
      data: { stockReservationExpiresAt: new Date(Date.now() - 1000) },
    });
    const expiredIntent = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${secondOrder.body.id}/payments`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(409);
    expect(expiredIntent.body).toMatchObject({ code: 'ORDER_EXPIRED' });
    const secondPendingState = await prisma.withTenant(tenantId, async () => ({
      order: await prisma.order.findUniqueOrThrow({
        where: { id: secondOrder.body.id },
        select: { status: true },
      }),
      payments: await prisma.payment.count({
        where: { orderId: secondOrder.body.id },
      }),
      product: await prisma.product.findUniqueOrThrow({
        where: { id: expiryProduct.id },
        select: { stock: true },
      }),
    }));
    expect(secondPendingState.order.status).toBe(OrderStatus.PENDING_PAYMENT);
    expect(secondPendingState.payments).toBe(0);
    expect(secondPendingState.product.stock).toBe(1);
    const releasedSecond = await commerceService.releaseExpiredStockReservations(
      new Date(),
    );
    expect(releasedSecond.released).toBeGreaterThanOrEqual(1);
    const secondState = await prisma.withTenant(tenantId, async () => ({
      order: await prisma.order.findUniqueOrThrow({
        where: { id: secondOrder.body.id },
        select: { status: true },
      }),
      payments: await prisma.payment.count({
        where: { orderId: secondOrder.body.id },
      }),
      product: await prisma.product.findUniqueOrThrow({
        where: { id: expiryProduct.id },
        select: { stock: true },
      }),
    }));
    expect(secondState.order.status).toBe(OrderStatus.CANCELLED);
    expect(secondState.payments).toBe(0);
    expect(secondState.product.stock).toBe(3);
  });

  it('enforces customer ownership and RLS on cart and payment tables', async () => {
    const crossStore = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/cart/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId: productAId, quantity: 1 })
      .expect(200);
    expect(crossStore.body.items).toHaveLength(1);
    await request(app.getHttpServer())
      .delete(`/api/v1/storefront/${tenantSlug}/customer/cart`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);

    const otherLogin = await request(app.getHttpServer())
      .post('/api/v1/customer/auth/login')
      .send({ phone: otherCustomerPhone, password })
      .expect(200);
    const otherToken = otherLogin.body.accessToken;

    const denied = await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/customer/cart`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(404);
    expect(denied.body.message).toBe('Storefront not found');

    await request(app.getHttpServer())
      .get(`/api/v1/customer/orders/${orderId}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(404);

    const otherAdmin = await prisma.user.findFirstOrThrow({
      where: { tenantId: otherTenantId, role: UserRole.ADMIN },
    });
    const otherAdminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        tenantId: otherTenantId,
        email: otherAdmin.email,
        password,
      })
      .expect(200);
    const shippingPhoto = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/JkAAAAAASUVORK5CYII=',
      'base64',
    );
    const crossAdmin = await request(app.getHttpServer())
      .post(`/api/v1/storefront-admin/orders/${orderId}/ship`)
      .set('Authorization', `Bearer ${otherAdminLogin.body.accessToken}`)
      .field('carrier', '越权')
      .field('trackingNo', 'X')
      .attach('photos', shippingPhoto, {
        filename: 'parcel.png',
        contentType: 'image/png',
      })
      .expect(404);
    expect(crossAdmin.body.statusCode).toBe(404);

    await prisma.cartItem.create({
      data: {
        tenantId: otherTenantId,
        customerId: otherCustomerId,
        productId: otherTenantProductId,
        quantity: 1,
      },
    });
    const otherRows = await prisma.withTenant(otherTenantId, () =>
      prisma.cartItem.findMany(),
    );
    expect(otherRows.every((row) => row.tenantId === otherTenantId)).toBe(true);
    expect(
      otherRows.some((row) => row.customerId === customerId),
    ).toBe(false);
    await expect(
      prisma.withTenant(otherTenantId, () =>
        prisma.cartItem.create({
          data: {
            tenantId,
            customerId: otherCustomerId,
            productId: otherTenantProductId,
            quantity: 1,
          },
        }),
      ),
    ).rejects.toThrow();

    const otherPayments = await prisma.withTenant(otherTenantId, () =>
      prisma.payment.findMany(),
    );
    expect(otherPayments.every((row) => row.tenantId === otherTenantId)).toBe(true);
    expect(otherPayments.some((row) => row.orderId === orderId)).toBe(false);

    const policies = await prisma.$queryRaw<
      Array<{ tablename: string; policyname: string }>
    >`SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('CartItem', 'Payment')`;
    expect(policies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tablename: 'CartItem', policyname: 'tenant_isolation' }),
        expect.objectContaining({ tablename: 'Payment', policyname: 'tenant_isolation' }),
      ]),
    );
  });
});
