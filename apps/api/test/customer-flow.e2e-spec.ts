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
import request from 'supertest';
import { io, Socket } from 'socket.io-client';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from '../src/common/database/prisma.service';

jest.setTimeout(15000);

describe('customer ticket flow (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let tenantId: string;
  let otherTenantId: string;
  let uploadDirectory: string;
  let customerId: string;
  let adminToken: string;
  let agentToken: string;
  let customerToken: string;
  let customerRefreshToken: string;
  let sameTenantOtherCustomerToken: string;
  let otherCustomerToken: string;
  const sockets: Socket[] = [];

  const password = 'E2E-only-password-2026';
  const slugSuffix = randomUUID().slice(0, 8);
  const tenantSlug = `e2e-${slugSuffix}`;
  const otherTenantSlug = `e2e-other-${slugSuffix}`;
  const customerPhone = `+1555${Date.now().toString().slice(-7)}`;
  const otherCustomerPhone = `+1666${Date.now().toString().slice(-7)}`;
  const sameTenantOtherCustomerPhone = `+1777${Date.now().toString().slice(-7)}`;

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
    uploadDirectory = await mkdtemp(join(tmpdir(), 'aftersale-e2e-uploads-'));
    process.env.UPLOAD_DIR = uploadDirectory;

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
          .send({ phone: customerPhone, password })
          .expect(200),
        request(app.getHttpServer())
          .post('/api/v1/customer/auth/login')
        .send({
          phone: sameTenantOtherCustomerPhone,
          password,
          })
          .expect(200),
        request(app.getHttpServer())
          .post('/api/v1/customer/auth/login')
        .send({
          phone: otherCustomerPhone,
          password,
          })
          .expect(200),
    ]);
    expect(customerLogin.body.customer).not.toHaveProperty('tenantId');
    adminToken = adminLogin.body.accessToken;
    agentToken = agentLogin.body.accessToken;
    customerToken = customerLogin.body.accessToken;
    customerRefreshToken = customerLogin.body.refreshToken;
    sameTenantOtherCustomerToken =
      sameTenantOtherCustomerLogin.body.accessToken;
    otherCustomerToken = otherCustomerLogin.body.accessToken;
  }, 30000);

  afterAll(async () => {
    for (const socket of sockets) socket.disconnect();
    if (prisma && tenantId && otherTenantId) {
      await prisma.ticket.deleteMany({
        where: { tenantId: { in: [tenantId, otherTenantId] } },
      });
      await prisma.auditLog.deleteMany({
        where: { tenantId: { in: [tenantId, otherTenantId] } },
      });
      await prisma.knowledgeArticle.deleteMany({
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
    if (uploadDirectory) {
      await rm(uploadDirectory, { recursive: true, force: true });
    }
  });

  it('submits, processes, replies to, resolves and closes a customer ticket', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/customer/auth/login')
      .send({ tenantId, phone: customerPhone, password })
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/v1/customer/auth/me')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body).not.toHaveProperty('tenantId');
      });

    const rotatedSession = await request(app.getHttpServer())
      .post('/api/v1/customer/auth/refresh')
      .send({ refreshToken: customerRefreshToken })
      .expect(200);
    customerToken = rotatedSession.body.accessToken;
    const staleRefreshToken = customerRefreshToken;
    customerRefreshToken = rotatedSession.body.refreshToken;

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

    const dashboard = await request(app.getHttpServer())
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(dashboard.body.total).toBe(1);
    expect(dashboard.body.byStatus.OPEN).toBe(1);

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
      .post('/api/v1/knowledge-articles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: '退货政策',
        content: '签收后七天内可申请无理由退货，请保持商品完好。',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/ai/tickets/${ticketId}/priority-suggestion`)
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(201)
      .expect(({ body }) => {
        expect(body.source).toBe('RULE_FALLBACK');
        expect(body.suggestedPriority).toBe('HIGH');
      });

    await request(app.getHttpServer())
      .post(`/api/v1/ai/tickets/${ticketId}/summary`)
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(201)
      .expect(({ body }) => {
        expect(body.source).toBe('LOCAL_FALLBACK');
        expect(body.summary).toContain('问题概述');
      });

    await request(app.getHttpServer())
      .post(`/api/v1/ai/tickets/${ticketId}/reply-draft`)
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(201)
      .expect(({ body }) => {
        expect(body.source).toBe('LOCAL_FALLBACK');
        expect(body.requiresHumanConfirmation).toBe(true);
        expect(body.draft).toContain('商品无法正常使用');
      });

    const address = app.getHttpServer().address() as AddressInfo;
    const agentSocket = await connectSocket(
      `http://127.0.0.1:${address.port}/tickets`,
      agentToken,
    );
    const customerSocket = await connectSocket(
      `http://127.0.0.1:${address.port}/tickets`,
      customerToken,
    );
    const otherCustomerSocket = await connectSocket(
      `http://127.0.0.1:${address.port}/tickets`,
      sameTenantOtherCustomerToken,
    );
    sockets.push(agentSocket, customerSocket, otherCustomerSocket);
    await joinSocket(agentSocket, ticketId);
    await joinSocket(customerSocket, ticketId);
    const joinError = onceSocketEvent<{ code: string }>(
      otherCustomerSocket,
      'ticket:error',
    );
    otherCustomerSocket.emit('ticket:join', { ticketId });
    await expect(joinError).resolves.toEqual({ code: 'TICKET_NOT_FOUND' });

    const customerMessages: Array<{ message: { content: string; isInternal: boolean } }> =
      [];
    const agentMessages: Array<{ message: { content: string; isInternal: boolean } }> =
      [];
    customerSocket.on('ticket:message', (event) => customerMessages.push(event));
    agentSocket.on('ticket:message', (event) => agentMessages.push(event));

    const internalDelivery = onceSocketEvent<{ message: { content: string } }>(
      agentSocket,
      'ticket:message',
    );
    await request(app.getHttpServer())
      .post(`/api/v1/tickets/${ticketId}/messages`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ content: '内部检查备注，不应暴露', isInternal: true })
      .expect(201);
    await internalDelivery;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(customerMessages).toHaveLength(0);

    const publicDelivery = onceSocketEvent<{
      message: { content: string; isInternal: boolean };
    }>(customerSocket, 'ticket:message');
    await request(app.getHttpServer())
      .post(`/api/v1/tickets/${ticketId}/messages`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ content: '我们正在为您检查设备。', isInternal: false })
      .expect(201);
    await expect(publicDelivery).resolves.toMatchObject({
      message: {
        content: '我们正在为您检查设备。',
        isInternal: false,
      },
    });
    expect(agentMessages).toHaveLength(2);

    const internalAttachment = await request(app.getHttpServer())
      .post(`/api/v1/tickets/${ticketId}/attachments`)
      .set('Authorization', `Bearer ${agentToken}`)
      .field('isInternal', 'true')
      .attach('file', Buffer.from([0xff, 0xd8, 0xff, 0x00]), {
        filename: 'internal.jpg',
        contentType: 'image/jpeg',
      })
      .expect(201);
    expect(internalAttachment.body.isInternal).toBe(true);

    const publicAttachment = await request(app.getHttpServer())
      .post(`/api/v1/tickets/${ticketId}/attachments`)
      .set('Authorization', `Bearer ${agentToken}`)
      .field('isInternal', 'false')
      .attach(
        'file',
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        {
          filename: '售后凭证.png',
          contentType: 'image/png',
        },
      )
      .expect(201);
    expect(publicAttachment.body.isInternal).toBe(false);
    expect(publicAttachment.body.originalName).toBe('售后凭证.png');

    const waitingStatus = onceSocketEvent<{
      ticketId: string;
      status: string;
    }>(customerSocket, 'ticket:status');
    await request(app.getHttpServer())
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ status: TicketStatus.WAITING_CUSTOMER, expectedVersion: 4 })
      .expect(200);
    await expect(waitingStatus).resolves.toMatchObject({
      ticketId,
      status: TicketStatus.WAITING_CUSTOMER,
    });

    const customerDetail = await request(app.getHttpServer())
      .get(`/api/v1/customer/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(customerDetail.body.messages).toHaveLength(2);
    expect(customerDetail.body.attachments).toHaveLength(1);
    expect(customerDetail.body.attachments[0].id).toBe(
      publicAttachment.body.id,
    );
    expect(
      JSON.stringify(customerDetail.body.messages),
    ).not.toContain('内部检查备注');
    await request(app.getHttpServer())
      .get(
        `/api/v1/customer/tickets/${ticketId}/attachments/${internalAttachment.body.id}`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .delete(
        `/api/v1/customer/tickets/${ticketId}/attachments/${publicAttachment.body.id}`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .delete(
        `/api/v1/tickets/${ticketId}/attachments/${internalAttachment.body.id}`,
      )
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(200)
      .expect(({ body }) => expect(body.success).toBe(true));

    const customerUpload = await request(app.getHttpServer())
      .post(`/api/v1/customer/tickets/${ticketId}/attachments`)
      .set('Authorization', `Bearer ${customerToken}`)
      .attach(
        'file',
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        { filename: '消费者补充.png', contentType: 'image/png' },
      )
      .expect(201);
    expect(customerUpload.body.uploaderType).toBe('CUSTOMER');
    await request(app.getHttpServer())
      .delete(
        `/api/v1/customer/tickets/${ticketId}/attachments/${customerUpload.body.id}`,
      )
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200)
      .expect(({ body }) => expect(body.success).toBe(true));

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

    await request(app.getHttpServer())
      .post('/api/v1/customer/auth/refresh')
      .send({ refreshToken: staleRefreshToken })
      .expect(401);
  });


  it('enforces tenant isolation at the PostgreSQL RLS layer', async () => {
    const rowLevelResult = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
      await tx.$executeRawUnsafe('SET LOCAL ROLE aftersale_rls_app');
      const ownTenant = await tx.tenant.findUnique({ where: { id: tenantId } });
      const foreignTenant = await tx.tenant.findUnique({
        where: { id: otherTenantId },
      });
      const visibleTickets = await tx.ticket.count();
      const foreignTickets = await tx.ticket.count({
        where: { tenantId: otherTenantId },
      });
      return { ownTenant, foreignTenant, visibleTickets, foreignTickets };
    });

    expect(rowLevelResult.ownTenant?.id).toBe(tenantId);
    expect(rowLevelResult.foreignTenant).toBeNull();
    expect(rowLevelResult.foreignTickets).toBe(0);
    expect(rowLevelResult.visibleTickets).toBeGreaterThanOrEqual(1);

    const withoutTenantContext = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE aftersale_rls_app');
      return tx.tenant.count();
    });
    expect(withoutTenantContext).toBe(0);
  });

  it('rate limits repeated employee login failures', async () => {
    const email = `ratelimit-${slugSuffix}@example.test`;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ tenantId, email, password })
        .expect(401);
    }

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ tenantId, email, password })
      .expect(429)
      .expect(({ body }) =>
        expect(body.code).toBe('TOO_MANY_LOGIN_ATTEMPTS'),
      );
  });
});

async function connectSocket(url: string, token: string): Promise<Socket> {
  const socket = io(url, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
  });
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error('WebSocket connection timed out')),
      5000,
    );
    socket.once('connect', () => {
      clearTimeout(timeout);
      resolve();
    });
    socket.once('connect_error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
  return socket;
}

async function joinSocket(socket: Socket, ticketId: string): Promise<void> {
  const joined = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error('WebSocket ticket join timed out')),
      5000,
    );
    socket.once('ticket:joined', (event: { ticketId: string }) => {
      clearTimeout(timeout);
      if (event.ticketId !== ticketId) {
        reject(new Error('Joined a different ticket room'));
        return;
      }
      resolve();
    });
  });
  socket.emit('ticket:join', { ticketId });
  await joined;
}

function onceSocketEvent<T>(socket: Socket, eventName: string): Promise<T> {
  return new Promise((resolve) => {
    socket.once(eventName, resolve);
  });
}
