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

  it('requires agent confirmation before payment and fulfills/refunds the order', async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantSlug}/customer/orders`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send(shipping)
      .expect(201);
    orderId = created.body.id;
    expect(created.body).toMatchObject({
      status: OrderStatus.PENDING_CONFIRMATION,
      source: 'STOREFRONT',
      subtotalAmount: '30',
      shippingFee: '10',
      amount: '40',
      currency: 'CNY',
      ...shipping,
    });
    expect(created.body.items).toEqual([
      expect.objectContaining({
        sku: `product-a-${suffix}`,
        title: '在线商品 A',
        quantity: 1,
      }),
    ]);
    expect(created.body.payments).toEqual([]);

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

    const prematurePayment = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${orderId}/payments`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(409);
    expect(prematurePayment.body).toMatchObject({
      code: 'ORDER_NOT_PAYABLE',
    });

    const confirmed = await request(app.getHttpServer())
      .post(`/api/v1/storefront-admin/orders/${orderId}/confirm`)
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(200);
    expect(confirmed.body.status).toBe(OrderStatus.PENDING_PAYMENT);
    expect(confirmed.body.payments).toEqual([]);
    await request(app.getHttpServer())
      .post(`/api/v1/storefront-admin/orders/${orderId}/confirm`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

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
      order: { status: OrderStatus.PAID },
    });
    expect(paid.body.payment.paidAt).toBeTruthy();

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
        'STOREFRONT_ORDER_CONFIRMED',
        'STOREFRONT_PAYMENT_FAILED',
        'STOREFRONT_PAYMENT_SUCCEEDED',
        'STOREFRONT_ORDER_SHIPPED',
        'STOREFRONT_ORDER_COMPLETED',
        'STOREFRONT_ORDER_REFUNDED',
      ]),
    );
  });

  it('prevents duplicate orders from concurrent checkout and supports cancellation', async () => {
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

    const cancelled = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${createdOrder.id}/cancel`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(cancelled.body).toMatchObject({ status: OrderStatus.CANCELLED });
    expect(cancelled.body.payments).toEqual([]);

    const attempts = await request(app.getHttpServer())
      .post(
        `/api/v1/storefront/${tenantSlug}/customer/orders/${createdOrder.id}/payments`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(409);
    expect(attempts.body).toMatchObject({ code: 'ORDER_NOT_PAYABLE' });
    await request(app.getHttpServer())
      .post(
        `/api/v1/storefront-admin/orders/${createdOrder.id}/confirm`,
      )
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(409);

    const secondOrderCount = await prisma.order.count({
      where: { tenantId, customerId, source: 'STOREFRONT' },
    });
    expect(secondOrderCount).toBeGreaterThanOrEqual(2);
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
