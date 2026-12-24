import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  AfterSaleStatus,
  CustomerStatus,
  FollowUpStatus,
  OrderStatus,
  TenantStatus,
  TicketStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { hash } from 'bcryptjs';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/common/database/prisma.service';

jest.setTimeout(30000);

describe('orders, after-sales, CRM and follow-ups (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tenantId: string;
  let otherTenantId: string;
  let adminId: string;
  let agentId: string;
  let customerId: string;
  let otherCustomerId: string;
  let otherTenantCustomerId: string;
  let adminToken: string;
  let agentToken: string;
  let customerToken: string;
  let customerAPhone: string;
  let otherCustomerPhone: string;
  let otherTenantCustomerPhone: string;
  let shippedOrderId: string;
  let otherCustomerOrderId: string;
  let otherTenantOrderId: string;
  let ticketId: string;

  const password = 'E2E-only-password-2026';
  const suffix = randomUUID().slice(0, 8);
  const tenantSlug = `e2e-v1-${suffix}`;
  const otherTenantSlug = `e2e-v1-other-${suffix}`;
  const mockPrefix = `V1-${suffix}`;

  beforeAll(async () => {
    process.env.SLA_QUEUE_ENABLED = 'false';
    await ConfigModule.forRoot({ isGlobal: true });
    const testDatabaseUrl = process.env.TEST_DATABASE_URL;
    if (!testDatabaseUrl) {
      throw new Error(
        'TEST_DATABASE_URL is required. Use the isolated db-test Compose service.',
      );
    }
    if (!testDatabaseUrl.includes('aftersale_test')) {
      throw new Error('E2E tests only run against a database named aftersale_test.');
    }
    process.env.DATABASE_URL = testDatabaseUrl;
    process.env.JWT_ACCESS_SECRET ??=
      'test-only-secret-that-is-long-enough-for-jwt-signing';
    process.env.UPLOAD_DIR ??= '/tmp/aftersale-e2e-v1-uploads';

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
    await app.listen(0);
    prisma = app.get(PrismaService);

    const tenant = await prisma.tenant.create({
      data: { name: 'E2E V1 Tenant', slug: tenantSlug, status: TenantStatus.ACTIVE },
    });
    tenantId = tenant.id;
    const otherTenant = await prisma.tenant.create({
      data: {
        name: 'E2E V1 Other Tenant',
        slug: otherTenantSlug,
        status: TenantStatus.ACTIVE,
      },
    });
    otherTenantId = otherTenant.id;

    customerAPhone = `+1888${Date.now().toString().slice(-7)}`;
    otherCustomerPhone = `+1899${Date.now().toString().slice(-7)}`;
    otherTenantCustomerPhone = `+1877${Date.now().toString().slice(-7)}`;

    const [passwordHash, otherTenantPasswordHash, adminHash, agentHash] =
      await Promise.all([
      hash(password, 10),
      hash('Other-tenant-password-2026', 10),
      hash(password, 10),
      hash(password, 10),
      ]);
    const admin = await prisma.user.create({
      data: {
        tenantId,
        email: `admin-v1-${suffix}@example.test`,
        passwordHash: adminHash,
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      },
    });
    adminId = admin.id;
    const agent = await prisma.user.create({
      data: {
        tenantId,
        email: `agent-v1-${suffix}@example.test`,
        passwordHash: agentHash,
        role: UserRole.AGENT,
        status: UserStatus.ACTIVE,
      },
    });
    agentId = agent.id;
    const customer = await prisma.customer.create({
      data: {
        tenantId,
        name: 'E2E V1 Customer',
        phone: customerAPhone,
        passwordHash,
        status: CustomerStatus.ACTIVE,
      },
    });
    customerId = customer.id;
    const otherCustomer = await prisma.customer.create({
      data: {
        tenantId,
        name: 'E2E V1 Other Customer',
        phone: otherCustomerPhone,
        passwordHash,
        status: CustomerStatus.ACTIVE,
      },
    });
    otherCustomerId = otherCustomer.id;
    const otherTenantCustomer = await prisma.customer.create({
      data: {
        tenantId: otherTenantId,
        name: 'E2E V1 Tenant B Customer',
        phone: customerAPhone,
        passwordHash: otherTenantPasswordHash,
        status: CustomerStatus.ACTIVE,
      },
    });
    otherTenantCustomerId = otherTenantCustomer.id;
    await prisma.customer.create({
      data: {
        tenantId: otherTenantId,
        name: 'E2E V1 Tenant B Customer 2',
        phone: otherTenantCustomerPhone,
        passwordHash,
        status: CustomerStatus.ACTIVE,
      },
    });

    otherCustomerOrderId = (
      await prisma.order.create({
        data: {
          tenantId,
          orderNo: `MANUAL-A2-${suffix}`,
          customerId: otherCustomerId,
          source: 'MANUAL',
          amount: 39.9,
          status: OrderStatus.PAID,
          placedAt: new Date(),
          items: {
            create: {
              title: '其他客户商品',
              quantity: 1,
              unitAmount: 39.9,
            },
          },
        },
      })
    ).id;

    otherTenantOrderId = (
      await prisma.order.create({
        data: {
          tenantId: otherTenantId,
          orderNo: `MANUAL-B-${suffix}`,
          customerId: otherTenantCustomerId,
          source: 'MANUAL',
          amount: 88,
          status: OrderStatus.PAID,
          placedAt: new Date(),
        },
      })
    ).id;

    const [adminLogin, agentLogin, customerLogin] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ tenantId, email: admin.email, password })
        .expect(200),
      request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ tenantId, email: agent.email, password })
        .expect(200),
      request(app.getHttpServer())
        .post('/api/v1/customer/auth/login')
        .send({ phone: customerAPhone, password })
        .expect(200),
    ]);
    adminToken = adminLogin.body.accessToken;
    agentToken = agentLogin.body.accessToken;
    customerToken = customerLogin.body.accessToken;
  }, 30000);

  afterAll(async () => {
    if (prisma && tenantId && otherTenantId) {
      const tenants = { in: [tenantId, otherTenantId] };
      await prisma.followUpTask.deleteMany({ where: { tenantId: tenants } });
      await prisma.afterSaleRequest.deleteMany({ where: { tenantId: tenants } });
      await prisma.ticket.deleteMany({ where: { tenantId: tenants } });
      await prisma.order.deleteMany({ where: { tenantId: tenants } });
      await prisma.erpConnection.deleteMany({ where: { tenantId: tenants } });
      await prisma.auditLog.deleteMany({ where: { tenantId: tenants } });
      await prisma.customer.deleteMany({ where: { tenantId: tenants } });
      await prisma.user.deleteMany({ where: { tenantId: tenants } });
      await prisma.tenant.deleteMany({
        where: { id: { in: [tenantId, otherTenantId] } },
      });
    }
    await app?.close();
  });

  it('syncs orders from a mock ERP idempotently and matches customers by phone', async () => {
    const createConnection = await request(app.getHttpServer())
      .post('/api/v1/erp/connections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'E2E Mock ERP',
        provider: 'MOCK',
        apiKey: 'mock-api-key-secret',
        config: {
          samplePrefix: mockPrefix,
          customerPhone: customerAPhone,
        },
      })
      .expect(201);
    expect(createConnection.body.hasCredential).toBe(true);
    expect(createConnection.body.credentialCipher).toBeUndefined();
    const connectionId = createConnection.body.id as string;

    const storedConnection = await prisma.erpConnection.findFirstOrThrow({
      where: { id: connectionId, tenantId },
    });
    expect(storedConnection.credentialCipher).not.toContain('mock-api-key-secret');

    await request(app.getHttpServer())
      .get('/api/v1/erp/connections')
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/erp/connections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Second ERP', provider: 'MOCK' })
      .expect(409);

    const firstSync = await request(app.getHttpServer())
      .post(`/api/v1/erp/connections/${connectionId}/sync`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    expect(firstSync.body).toMatchObject({
      status: 'SUCCEEDED',
      fetchedCount: 3,
      createdCount: 3,
      updatedCount: 0,
      failedCount: 0,
    });

    const secondSync = await request(app.getHttpServer())
      .post(`/api/v1/erp/connections/${connectionId}/sync`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    expect(secondSync.body).toMatchObject({
      status: 'SUCCEEDED',
      fetchedCount: 3,
      createdCount: 0,
      updatedCount: 3,
      failedCount: 0,
    });

    const ordersResponse = await request(app.getHttpServer())
      .get('/api/v1/orders?pageSize=100')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const mockOrders = (
      ordersResponse.body.items as Array<{
        id: string;
        orderNo: string;
        customerId: string | null;
      }>
    ).filter((order) => order.orderNo.startsWith(`ERP-${mockPrefix}-`));
    expect(mockOrders).toHaveLength(3);

    const shipped = mockOrders.find(
      (order) => order.orderNo === `ERP-${mockPrefix}-1002`,
    );
    expect(shipped).toBeTruthy();
    shippedOrderId = shipped!.id;
    expect(shipped!.customerId).toBe(customerId);

    const unmatched = mockOrders.find(
      (order) => order.orderNo === `ERP-${mockPrefix}-1003`,
    );
    expect(unmatched?.customerId).toBeNull();

    const orderDetail = await request(app.getHttpServer())
      .get(`/api/v1/orders/${shippedOrderId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(orderDetail.body.items).toHaveLength(2);
    expect(
      await prisma.orderItem.count({ where: { tenantId, orderId: shippedOrderId } }),
    ).toBe(2);

    const runs = await request(app.getHttpServer())
      .get('/api/v1/erp/sync-runs')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(runs.body.pagination.total).toBe(2);

    const unmatchedOrder = await request(app.getHttpServer())
      .get('/api/v1/orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .query({ keyword: `ERP-${mockPrefix}-1003` })
      .expect(200);
    expect(unmatchedOrder.body.items[0].customerId).toBeNull();
  });

  it('restricts each consumer to their own orders and validates ticket order ownership', async () => {
    const ownOrders = await request(app.getHttpServer())
      .get('/api/v1/customer/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(ownOrders.body.pagination.total).toBe(2);
    expect(
      ownOrders.body.items.every(
        (order: { orderNo: string }) => order.orderNo.startsWith(`ERP-${mockPrefix}-`),
      ),
    ).toBe(true);

    await request(app.getHttpServer())
      .get(`/api/v1/customer/orders/${otherCustomerOrderId}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/customer/orders/${otherTenantOrderId}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .post('/api/v1/customer/tickets')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        subject: '错误关联订单',
        description: '不应允许关联别人的订单',
        orderId: otherCustomerOrderId,
      })
      .expect(400);

    const created = await request(app.getHttpServer())
      .post('/api/v1/customer/tickets')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        subject: '商品运输破损',
        description: '收到货后发现外包装破损，申请售后。',
        orderId: shippedOrderId,
      })
      .expect(201);
    ticketId = created.body.id;
    expect(created.body.order?.id).toBe(shippedOrderId);
    expect(created.body.order?.items).toHaveLength(2);
    expect(created.body.order?.customerId).toBeUndefined();
    expect(created.body.customer).toBeUndefined();

    await request(app.getHttpServer())
      .get(`/api/v1/orders/${otherTenantOrderId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
  });

  it('supports staff-created tickets, order linking changes and after-sale permissions', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        subject: '电话建单：申请换货',
        description: '客户来电反馈尺码不合适，员工代建工单。',
        customerId,
        orderId: shippedOrderId,
        priority: 'HIGH',
      })
      .expect(201);
    const employeeTicketId = created.body.id as string;
    expect(created.body.customerId).toBe(customerId);
    expect(created.body.orderId).toBe(shippedOrderId);

    await request(app.getHttpServer())
      .post(`/api/v1/tickets/${employeeTicketId}/after-sales`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ type: 'EXCHANGE', reason: '未接单客服不应创建售后' })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/tickets/${employeeTicketId}/order`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ orderId: otherCustomerOrderId })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`/api/v1/tickets/${employeeTicketId}/order`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ orderId: null })
      .expect(200)
      .expect(({ body }) => expect(body.orderId).toBeNull());
    await request(app.getHttpServer())
      .patch(`/api/v1/tickets/${employeeTicketId}/order`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ orderId: shippedOrderId })
      .expect(200)
      .expect(({ body }) => expect(body.orderId).toBe(shippedOrderId));

    await request(app.getHttpServer())
      .post(`/api/v1/tickets/${ticketId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ assigneeId: agentId, expectedVersion: 0 })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ status: TicketStatus.IN_PROGRESS, expectedVersion: 1 })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/tickets/${ticketId}/after-sales`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        type: 'REFUND',
        reason: '商品破损，申请部分退款',
        orderId: otherCustomerOrderId,
      })
      .expect(400);

    const afterSale = await request(app.getHttpServer())
      .post(`/api/v1/tickets/${ticketId}/after-sales`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ type: 'REFUND', reason: '商品破损，申请退款' })
      .expect(201);
    const afterSaleId = afterSale.body.id as string;
    expect(afterSale.body.orderId).toBe(shippedOrderId);
    expect(afterSale.body.status).toBe(AfterSaleStatus.PENDING_REVIEW);

    await request(app.getHttpServer())
      .patch(`/api/v1/after-sales/${afterSaleId}`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ status: AfterSaleStatus.COMPLETED })
      .expect(400)
      .expect(({ body }) =>
        expect(body.code).toBe('INVALID_AFTER_SALE_TRANSITION'),
      );

    await request(app.getHttpServer())
      .patch(`/api/v1/after-sales/${afterSaleId}`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        status: AfterSaleStatus.PROCESSING,
        note: '内部核查中，不向客户展示',
        isInternal: true,
      })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/after-sales/${afterSaleId}`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        status: AfterSaleStatus.WAITING_EXTERNAL,
        externalRef: 'ERP-RMA-001',
        note: '已提交 ERP 等待退款处理',
        isInternal: false,
      })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/after-sales/${afterSaleId}`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        status: AfterSaleStatus.COMPLETED,
        note: '退款已完成，请注意查收',
        isInternal: false,
      })
      .expect(200);

    const customerView = await request(app.getHttpServer())
      .get(`/api/v1/customer/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(customerView.body.afterSales).toHaveLength(1);
    expect(customerView.body.afterSales[0].status).toBe(
      AfterSaleStatus.COMPLETED,
    );
    expect(customerView.body.afterSales[0].events).toHaveLength(2);
    expect(customerView.body.afterSales[0].externalRef).toBeUndefined();
    const customerBody = JSON.stringify(customerView.body);
    expect(customerBody).not.toContain('内部核查中');
    expect(customerBody).not.toContain('ERP-RMA-001');

    const agentView = await request(app.getHttpServer())
      .get(`/api/v1/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(200);
    expect(agentView.body.afterSales[0].events).toHaveLength(4);
    expect(JSON.stringify(agentView.body)).toContain('内部核查中');
    expect(agentView.body.afterSales[0].externalRef).toBe('ERP-RMA-001');
  });

  it('creates customer notes and deduplicates manual follow-up tasks', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/customers/${customerId}/notes`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ content: '客户偏好微信联系，问题较急。' })
      .expect(201);
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/customers/${customerId}`)
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(200);
    expect(detail.body.notes).toHaveLength(1);
    expect(detail.body.orders.length).toBeGreaterThanOrEqual(2);
    expect(detail.body.stats.afterSaleCount).toBe(1);

    const payload = {
      customerId,
      ticketId,
      orderId: shippedOrderId,
      title: '退款到账 3 天后回访',
      assigneeId: agentId,
      dueAt: new Date(Date.now() + 86_400_000).toISOString(),
    };
    const created = await request(app.getHttpServer())
      .post('/api/v1/follow-ups')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(payload)
      .expect(201);
    const followUpId = created.body.id as string;
    expect(created.body.status).toBe(FollowUpStatus.PENDING);

    await request(app.getHttpServer())
      .post('/api/v1/follow-ups')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(payload)
      .expect(409);

    await request(app.getHttpServer())
      .post('/api/v1/follow-ups')
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ ...payload, title: '代管理员建任务', assigneeId: adminId })
      .expect(403);

    const agentList = await request(app.getHttpServer())
      .get('/api/v1/follow-ups?status=PENDING')
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(200);
    expect(
      agentList.body.items.some((task: { id: string }) => task.id === followUpId),
    ).toBe(true);

    await request(app.getHttpServer())
      .patch(`/api/v1/follow-ups/${followUpId}`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ status: FollowUpStatus.COMPLETED })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`/api/v1/follow-ups/${followUpId}`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        status: FollowUpStatus.COMPLETED,
        result: '客户确认退款已到账，对处理满意。',
      })
      .expect(200)
      .expect(({ body }) => {
        expect(body.status).toBe(FollowUpStatus.COMPLETED);
        expect(body.completedAt).toBeTruthy();
      });
    await request(app.getHttpServer())
      .patch(`/api/v1/follow-ups/${followUpId}`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        status: FollowUpStatus.CANCELLED,
        result: '重复操作',
      })
      .expect(409);

    await request(app.getHttpServer())
      .get('/api/v1/follow-ups')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(({ status }) => expect([401, 403]).toContain(status));
  });

  it('enforces tenant row-level security for new V1 tables', async () => {
    const counts = await prisma.withTenant(tenantId, async () => ({
      otherOrders: await prisma.order.count({
        where: { tenantId: otherTenantId },
      }),
      ownOrders: await prisma.order.count(),
      otherConnections: await prisma.erpConnection.count({
        where: { tenantId: otherTenantId },
      }),
      otherAfterSales: await prisma.afterSaleRequest.count({
        where: { tenantId: otherTenantId },
      }),
      otherFollowUps: await prisma.followUpTask.count({
        where: { tenantId: otherTenantId },
      }),
      otherNotes: await prisma.customerNote.count({
        where: { tenantId: otherTenantId },
      }),
      otherItems: await prisma.orderItem.count({
        where: { tenantId: otherTenantId },
      }),
    }));
    expect(counts.otherOrders).toBe(0);
    expect(counts.otherConnections).toBe(0);
    expect(counts.otherAfterSales).toBe(0);
    expect(counts.otherFollowUps).toBe(0);
    expect(counts.otherNotes).toBe(0);
    expect(counts.otherItems).toBe(0);
    expect(counts.ownOrders).toBeGreaterThanOrEqual(4);

    const crossTenant = await prisma.withTenant(tenantId, async () =>
      prisma.customer.findFirst({
        where: { id: otherTenantCustomerId },
        select: { id: true },
      }),
    );
    expect(crossTenant).toBeNull();

    const otherOwn = await prisma.withTenant(otherTenantId, async () =>
      prisma.order.count({ where: { tenantId: otherTenantId } }),
    );
    expect(otherOwn).toBe(1);
  });
});
