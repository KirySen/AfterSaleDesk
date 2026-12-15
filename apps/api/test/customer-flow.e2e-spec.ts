import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  CustomerStatus,
  PrismaClient,
  TenantStatus,
  TicketStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { hash } from 'bcryptjs';
import request = require('supertest');
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/common/database/prisma.service';

describe('customer ticket flow (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let tenantId: string;
  let otherTenantId: string;
  let customerId: string;
  let adminToken: string;
  let agentToken: string;
  let customerToken: string;
  let sameTenantOtherCustomerToken: string;
  let otherCustomerToken: string;

  const password = 'E2E-only-password-2026';
  const slugSuffix = randomUUID().slice(0, 8);
  const tenantSlug = `e2e-${slugSuffix}`;
  const otherTenantSlug = `e2e-other-${slugSuffix}`;
  const customerPhone = `+1555${Date.now().toString().slice(-7)}`;
  const otherCustomerPhone = `+1666${Date.now().toString().slice(-7)}`;
  const sameTenantOtherCustomerPhone = `+1777${Date.now().toString().slice(-7)}`;

  beforeAll(async () => {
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
    await app.init();
    prisma = app.get(PrismaService);

    const tenant = await prisma.tenant.create({
      data: {
        name: 'E2E Tenant',
        slug: tenantSlug,
        status: TenantStatus.ACTIVE,
      },
    });
    tenantId = tenant.id;
    const otherTenant = await prisma.tenant.create({
      data: {
        name: 'E2E Other Tenant',
        slug: otherTenantSlug,
        status: TenantStatus.ACTIVE,
      },
    });
    otherTenantId = otherTenant.id;

    const [passwordHash, adminHash, agentHash] = await Promise.all([
      hash(password, 10),
      hash(password, 10),
      hash(password, 10),
    ]);
    const admin = await prisma.user.create({
      data: {
        tenantId,
        email: `admin-${slugSuffix}@example.test`,
        passwordHash: adminHash,
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      },
    });
    const agent = await prisma.user.create({
      data: {
        tenantId,
        email: `agent-${slugSuffix}@example.test`,
        passwordHash: agentHash,
        role: UserRole.AGENT,
        status: UserStatus.ACTIVE,
      },
    });
    const customer = await prisma.customer.create({
      data: {
        tenantId,
        name: 'E2E Customer',
        phone: customerPhone,
        passwordHash,
        status: CustomerStatus.ACTIVE,
      },
    });
    customerId = customer.id;
    await prisma.customer.create({
      data: {
        tenantId,
        name: 'Another Customer in Same Tenant',
        phone: sameTenantOtherCustomerPhone,
        passwordHash,
        status: CustomerStatus.ACTIVE,
      },
    });
    await prisma.customer.create({
      data: {
        tenantId: otherTenantId,
        name: 'Other Tenant Customer',
        phone: otherCustomerPhone,
        passwordHash,
        status: CustomerStatus.ACTIVE,
      },
    });

    const [
      adminLogin,
      agentLogin,
      customerLogin,
      sameTenantOtherCustomerLogin,
      otherCustomerLogin,
    ] = await Promise.all([
        request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({
            tenantId,
            email: admin.email,
            password,
          })
          .expect(200),
        request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({
            tenantId,
            email: agent.email,
            password,
          })
          .expect(200),
        request(app.getHttpServer())
          .post('/api/v1/customer/auth/login')
          .send({ tenantId, phone: customerPhone, password })
          .expect(200),
        request(app.getHttpServer())
          .post('/api/v1/customer/auth/login')
          .send({
            tenantId,
            phone: sameTenantOtherCustomerPhone,
            password,
          })
          .expect(200),
        request(app.getHttpServer())
          .post('/api/v1/customer/auth/login')
          .send({
            tenantId: otherTenantId,
            phone: otherCustomerPhone,
            password,
          })
          .expect(200),
      ]);
    adminToken = adminLogin.body.accessToken;
    agentToken = agentLogin.body.accessToken;
    customerToken = customerLogin.body.accessToken;
    sameTenantOtherCustomerToken =
      sameTenantOtherCustomerLogin.body.accessToken;
    otherCustomerToken = otherCustomerLogin.body.accessToken;
  }, 30000);

  afterAll(async () => {
    if (prisma && tenantId && otherTenantId) {
      await prisma.ticket.deleteMany({
        where: { tenantId: { in: [tenantId, otherTenantId] } },
      });
      await prisma.auditLog.deleteMany({
        where: { tenantId: { in: [tenantId, otherTenantId] } },
      });
      await prisma.customer.deleteMany({
        where: { tenantId: { in: [tenantId, otherTenantId] } },
      });
      await prisma.user.deleteMany({
        where: { tenantId: { in: [tenantId, otherTenantId] } },
      });
      await prisma.tenant.deleteMany({
        where: { id: { in: [tenantId, otherTenantId] } },
      });
    }
    await app?.close();
  });

  it('submits, processes, replies to, resolves and closes a customer ticket', async () => {
    const createResponse = await request(app.getHttpServer())
      .post('/api/v1/customer/tickets')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        subject: '商品无法正常使用',
        description: '设备无法开机，请协助处理。',
      })
      .expect(201);
    const ticketId = createResponse.body.id as string;
    expect(createResponse.body.status).toBe(TicketStatus.OPEN);
    expect(createResponse.body.messages).toHaveLength(1);

    await request(app.getHttpServer())
      .post(`/api/v1/tickets/${ticketId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        assigneeId: (await prisma.user.findFirstOrThrow({
          where: { tenantId, role: UserRole.AGENT },
        })).id,
        expectedVersion: 0,
      })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ status: TicketStatus.IN_PROGRESS, expectedVersion: 1 })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/tickets/${ticketId}/messages`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ content: '内部检查备注，不应暴露', isInternal: true })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/tickets/${ticketId}/messages`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ content: '我们正在为您检查设备。', isInternal: false })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ status: TicketStatus.WAITING_CUSTOMER, expectedVersion: 4 })
      .expect(200);

    const customerDetail = await request(app.getHttpServer())
      .get(`/api/v1/customer/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(customerDetail.body.messages).toHaveLength(2);
    expect(
      JSON.stringify(customerDetail.body.messages),
    ).not.toContain('内部检查备注');

    await request(app.getHttpServer())
      .post(`/api/v1/customer/tickets/${ticketId}/messages`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ content: '电源适配器已经重新插好。' })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ status: TicketStatus.RESOLVED, expectedVersion: 6 })
      .expect(200);

    const beforeClose = await request(app.getHttpServer())
      .get(`/api/v1/customer/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(beforeClose.body.status).toBe(TicketStatus.RESOLVED);
    await request(app.getHttpServer())
      .patch(`/api/v1/customer/tickets/${ticketId}/close`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ expectedVersion: 7 })
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe(TicketStatus.CLOSED));

    await request(app.getHttpServer())
      .get(`/api/v1/customer/tickets/${ticketId}`)
      .set(
        'Authorization',
        `Bearer ${sameTenantOtherCustomerToken}`,
      )
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/customer/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${otherCustomerToken}`)
      .expect(404);
    const auditCount = await prisma.auditLog.count({
      where: { tenantId, entityId: ticketId },
    });
    expect(auditCount).toBeGreaterThanOrEqual(7);
    expect(customerId).toBeTruthy();
  });
});
