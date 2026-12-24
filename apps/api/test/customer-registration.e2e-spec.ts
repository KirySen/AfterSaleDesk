import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { CustomerStatus, TenantStatus } from '@prisma/client';
import { hash } from 'bcryptjs';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/common/database/prisma.service';
import { ApiExceptionFilter } from '../src/common/filters/api-exception.filter';
import { MailService } from '../src/common/mail/mail.service';

jest.setTimeout(30000);

describe('customer email registration and phone login (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let mail: MailService;
  let tenantAId: string;
  let tenantBId: string;
  let inactiveTenantId: string;
  let tenantASlug: string;
  let tenantBSlug: string;
  let inactiveTenantSlug: string;
  const tenantAName = 'E2E Registration Store A';
  const tenantBName = 'E2E Registration Store B';

  const suffix = randomUUID().slice(0, 8);
  const strongPassword = 'RegisterPass2026';
  let phoneCounter = 0;

  function nextPhone() {
    phoneCounter += 1;
    const tail = `${Date.now().toString().slice(-7)}${phoneCounter
      .toString()
      .padStart(2, '0')}`;
    return `+1555${tail}`;
  }

  function uniqueEmail(tag: string) {
    return `reg-${suffix}-${tag.toLowerCase()}@example.test`;
  }

  function latestCodeFor(email: string, storeName?: string) {
    const messages = mail
      .getFakeOutbox()
      .filter(
        (item) =>
          item.to === email.toLowerCase() &&
          (!storeName || item.subject.includes(storeName)),
      );
    const last = messages[messages.length - 1];
    const match = last ? /验证码：(\d{6})/.exec(last.text) : null;
    if (!match) {
      throw new Error(`No verification code was captured for ${email}`);
    }
    return match[1];
  }

  async function sendCode(
    slug: string,
    email: string,
    expectedStatus = 200,
  ) {
    return request(app.getHttpServer())
      .post(`/api/v1/storefront/${slug}/customer/auth/email-code`)
      .send({ email })
      .expect(expectedStatus);
  }

  async function allowResend(email: string, tenantId: string) {
    const past = new Date(Date.now() - 120_000);
    await prisma.customerEmailVerification.updateMany({
      where: { tenantId, email: email.toLowerCase() },
      data: { createdAt: past, lastSentAt: past },
    });
  }

  function register(
    slug: string,
    payload: {
      email: string;
      code: string;
      phone: string;
      password: string;
      name?: string;
    },
  ) {
    return request(app.getHttpServer())
      .post(`/api/v1/storefront/${slug}/customer/auth/register`)
      .send(payload);
  }

  beforeAll(async () => {
    process.env.SLA_QUEUE_ENABLED = 'false';
    process.env.MAIL_DRIVER = 'fake';
    process.env.EMAIL_CODE_TTL_SECONDS = '600';
    process.env.EMAIL_CODE_COOLDOWN_SECONDS = '60';
    process.env.EMAIL_CODE_MAX_ATTEMPTS = '5';
    delete process.env.STOREFRONT_ONLINE_SALES_ENABLED;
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
    process.env.UPLOAD_DIR ??= '/tmp/aftersale-e2e-registration-uploads';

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
    mail = app.get(MailService);

    tenantASlug = `e2e-reg-a-${suffix}`;
    tenantBSlug = `e2e-reg-b-${suffix}`;
    inactiveTenantSlug = `e2e-reg-off-${suffix}`;
    const tenantA = await prisma.tenant.create({
      data: {
        name: tenantAName,
        slug: tenantASlug,
        status: TenantStatus.ACTIVE,
      },
    });
    tenantAId = tenantA.id;
    const tenantB = await prisma.tenant.create({
      data: {
        name: tenantBName,
        slug: tenantBSlug,
        status: TenantStatus.ACTIVE,
      },
    });
    tenantBId = tenantB.id;
    const inactive = await prisma.tenant.create({
      data: {
        name: 'E2E Inactive Store',
        slug: inactiveTenantSlug,
        status: TenantStatus.SUSPENDED,
      },
    });
    inactiveTenantId = inactive.id;
  });

  afterAll(async () => {
    if (prisma && tenantAId && tenantBId) {
      const tenants = { in: [tenantAId, tenantBId, inactiveTenantId] };
      await prisma.auditLog.deleteMany({ where: { tenantId: tenants } });
      await prisma.customerEmailVerification.deleteMany({
        where: { tenantId: tenants },
      });
      await prisma.customer.deleteMany({ where: { tenantId: tenants } });
      await prisma.tenant.deleteMany({
        where: { id: { in: [tenantAId, tenantBId, inactiveTenantId] } },
      });
    }
    await app?.close();
  });

  it('stores only a hash, enforces resend cooldown and isolates challenges with RLS', async () => {
    const email = uniqueEmail('Hash');
    const response = await sendCode(tenantASlug, `  ${email.toUpperCase()}  `);
    expect(response.body).toMatchObject({
      success: true,
      expiresInSeconds: 600,
      resendAfterSeconds: 60,
    });
    const code = latestCodeFor(email, tenantAName);
    expect(JSON.stringify(response.body)).not.toContain(code);
    expect(response.body).not.toHaveProperty('code');

    const challenge = await prisma.customerEmailVerification.findFirstOrThrow({
      where: { tenantId: tenantAId, email: email.toLowerCase() },
    });
    expect(challenge.codeHash).toMatch(/^[a-f0-9]{64}$/);
    expect(challenge.codeHash).not.toContain(code);
    expect(challenge.consumedAt).toBeNull();
    expect(challenge.invalidatedAt).toBeNull();
    expect(challenge.attempts).toBe(0);

    const cooldown = await sendCode(tenantASlug, email, 429);
    expect(cooldown.body).toMatchObject({ code: 'EMAIL_CODE_COOLDOWN' });

    const otherTenantRows = await prisma.withTenant(tenantBId, () =>
      prisma.customerEmailVerification.findMany(),
    );
    expect(otherTenantRows.some((row) => row.id === challenge.id)).toBe(false);
    expect(
      otherTenantRows.every((row) => row.tenantId === tenantBId),
    ).toBe(true);
    await expect(
      prisma.withTenant(tenantBId, () =>
        prisma.customerEmailVerification.create({
          data: {
            tenantId: tenantAId,
            email: 'cross-tenant-write@example.test',
            codeHash: 'a'.repeat(64),
            expiresAt: new Date(Date.now() + 60_000),
          },
        }),
      ),
    ).rejects.toThrow();

    const policies = await prisma.$queryRaw<
      Array<{ policyname: string; tablename: string }>
    >`SELECT policyname, tablename FROM pg_policies WHERE schemaname = 'public' AND tablename = 'CustomerEmailVerification'`;
    expect(policies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tablename: 'CustomerEmailVerification',
          policyname: 'tenant_isolation',
        }),
      ]),
    );

    await sendCode(inactiveTenantSlug, email, 404);
    await sendCode(`missing-store-${suffix}`, email, 404);
  });

  it('registers atomically after email verification and supports phone + password login without tenantId', async () => {
    const email = uniqueEmail('Member');
    const phone = nextPhone();
    await sendCode(tenantASlug, email);
    const code = latestCodeFor(email, tenantAName);

    const registered = await register(tenantASlug, {
      email: ` ${email.toUpperCase()} `,
      code,
      phone,
      password: strongPassword,
    }).expect(201);
    expect(registered.body.customer).toMatchObject({
      phone,
      email: email.toLowerCase(),
    });
    expect(registered.body.customer).not.toHaveProperty('tenantId');
    expect(registered.body).not.toHaveProperty('tenantId');
    expect(registered.body.accessToken).toEqual(expect.any(String));
    expect(registered.body.refreshToken).toEqual(expect.any(String));

    const customer = await prisma.customer.findFirstOrThrow({
      where: { tenantId: tenantAId, email: email.toLowerCase() },
    });
    expect(customer).toMatchObject({
      tenantId: tenantAId,
      phone,
      status: CustomerStatus.ACTIVE,
    });
    expect(customer.emailVerifiedAt).not.toBeNull();
    expect(customer.passwordHash).not.toBe(strongPassword);
    expect(customer.passwordHash?.startsWith('$2')).toBe(true);

    const consumed = await prisma.customerEmailVerification.findFirstOrThrow({
      where: { tenantId: tenantAId, email: email.toLowerCase() },
      orderBy: { createdAt: 'desc' },
    });
    expect(consumed.consumedAt).not.toBeNull();
    expect(consumed.consumedAt?.getTime()).toBeGreaterThan(0);

    const audit = await prisma.auditLog.findFirst({
      where: {
        tenantId: tenantAId,
        action: 'CUSTOMER_REGISTERED',
        entityId: customer.id,
      },
    });
    expect(audit).not.toBeNull();

    const replay = await register(tenantASlug, {
      email,
      code,
      phone,
      password: strongPassword,
    }).expect(400);
    expect(replay.body).toMatchObject({ code: 'EMAIL_CODE_INVALID' });
    expect(
      await prisma.customer.count({
        where: { tenantId: tenantAId, email: email.toLowerCase() },
      }),
    ).toBe(1);
    expect(
      await prisma.customer.count({
        where: { tenantId: tenantAId, phone },
      }),
    ).toBe(1);

    const login = await request(app.getHttpServer())
      .post('/api/v1/customer/auth/login')
      .send({ phone, password: strongPassword })
      .expect(200);
    expect(login.body.customer).not.toHaveProperty('tenantId');
    const me = await request(app.getHttpServer())
      .get('/api/v1/customer/auth/me')
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .expect(200);
    expect(me.body).toMatchObject({ id: customer.id, phone });
    expect(me.body).not.toHaveProperty('tenantId');

    const duplicateEmail = await sendCode(tenantASlug, email, 409);
    expect(duplicateEmail.body).toMatchObject({
      code: 'EMAIL_ALREADY_REGISTERED',
    });

    const otherEmail = uniqueEmail('MemberPhone');
    await sendCode(tenantASlug, otherEmail);
    const otherCode = latestCodeFor(otherEmail, tenantAName);
    const duplicatePhone = await register(tenantASlug, {
      email: otherEmail,
      code: otherCode,
      phone,
      password: strongPassword,
    }).expect(409);
    expect(duplicatePhone.body).toMatchObject({
      code: 'ACCOUNT_ALREADY_EXISTS',
    });
    expect(
      await prisma.customer.count({
        where: { tenantId: tenantAId, phone },
      }),
    ).toBe(1);
    const rejectedChallenge =
      await prisma.customerEmailVerification.findFirstOrThrow({
        where: { tenantId: tenantAId, email: otherEmail.toLowerCase() },
        orderBy: { createdAt: 'desc' },
      });
    expect(rejectedChallenge.consumedAt).toBeNull();
  });

  it('rejects expired codes, tracks wrong attempts and locks out repeated failures', async () => {
    const expiredEmail = uniqueEmail('Expired');
    const expiredPhone = nextPhone();
    await sendCode(tenantASlug, expiredEmail);
    const expiredCode = latestCodeFor(expiredEmail, tenantAName);
    await prisma.customerEmailVerification.updateMany({
      where: { tenantId: tenantAId, email: expiredEmail.toLowerCase() },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await register(tenantASlug, {
      email: expiredEmail,
      code: expiredCode,
      phone: expiredPhone,
      password: strongPassword,
    }).expect(400);
    expect(expired.body).toMatchObject({ code: 'EMAIL_CODE_EXPIRED' });
    const expiredChallenge =
      await prisma.customerEmailVerification.findFirstOrThrow({
        where: { tenantId: tenantAId, email: expiredEmail.toLowerCase() },
        orderBy: { createdAt: 'desc' },
      });
    expect(expiredChallenge.invalidatedAt).not.toBeNull();

    await allowResend(expiredEmail, tenantAId);
    await sendCode(tenantASlug, expiredEmail);
    const freshCode = latestCodeFor(expiredEmail, tenantAName);
    const wrongCode = freshCode === '000000' ? '111111' : '000000';
    const wrong = await register(tenantASlug, {
      email: expiredEmail,
      code: wrongCode,
      phone: expiredPhone,
      password: strongPassword,
    }).expect(400);
    expect(wrong.body).toMatchObject({ code: 'EMAIL_CODE_INVALID' });
    const afterWrong = await prisma.customerEmailVerification.findFirstOrThrow({
      where: { tenantId: tenantAId, email: expiredEmail.toLowerCase() },
      orderBy: { createdAt: 'desc' },
    });
    expect(afterWrong.attempts).toBe(1);

    const recovered = await register(tenantASlug, {
      email: expiredEmail,
      code: freshCode,
      phone: expiredPhone,
      password: strongPassword,
    }).expect(201);
    expect(recovered.body.customer.email).toBe(expiredEmail);

    const lockEmail = uniqueEmail('Lockout');
    const lockPhone = nextPhone();
    await sendCode(tenantASlug, lockEmail);
    const lockCode = latestCodeFor(lockEmail, tenantAName);
    const lockWrong = lockCode === '000000' ? '111111' : '000000';
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const response = await register(tenantASlug, {
        email: lockEmail,
        code: lockWrong,
        phone: lockPhone,
        password: strongPassword,
      }).expect(400);
      expect(response.body).toMatchObject({ code: 'EMAIL_CODE_INVALID' });
    }
    const exhausted = await register(tenantASlug, {
      email: lockEmail,
      code: lockWrong,
      phone: lockPhone,
      password: strongPassword,
    }).expect(400);
    expect(exhausted.body).toMatchObject({
      code: 'EMAIL_CODE_ATTEMPTS_EXCEEDED',
    });
    const lockChallenge =
      await prisma.customerEmailVerification.findFirstOrThrow({
        where: { tenantId: tenantAId, email: lockEmail.toLowerCase() },
        orderBy: { createdAt: 'desc' },
      });
    expect(lockChallenge.attempts).toBe(5);
    expect(lockChallenge.invalidatedAt).not.toBeNull();

    const afterLock = await register(tenantASlug, {
      email: lockEmail,
      code: lockCode,
      phone: lockPhone,
      password: strongPassword,
    }).expect(400);
    expect(afterLock.body).toMatchObject({ code: 'EMAIL_CODE_INVALID' });
    expect(
      await prisma.customer.count({
        where: { tenantId: tenantAId, email: lockEmail.toLowerCase() },
      }),
    ).toBe(0);
  });

  it('isolates the same email per tenant and safely resolves shared phones with passwords', async () => {
    const email = uniqueEmail('Shared');
    const sharedPhone = nextPhone();
    const passwordA = 'TenantAPass2026';
    const passwordB = 'TenantBPass2026';
    await sendCode(tenantASlug, email);
    await sendCode(tenantBSlug, email);
    const codeA = latestCodeFor(email, tenantAName);
    const codeB = latestCodeFor(email, tenantBName);

    const accountA = await register(tenantASlug, {
      email,
      code: codeA,
      phone: sharedPhone,
      password: passwordA,
      name: 'Shared Phone A',
    }).expect(201);
    const accountB = await register(tenantBSlug, {
      email,
      code: codeB,
      phone: sharedPhone,
      password: passwordB,
      name: 'Shared Phone B',
    }).expect(201);
    expect(accountA.body.customer.id).not.toBe(accountB.body.customer.id);
    expect(
      await prisma.customer.count({
        where: { tenantId: tenantAId, email: email.toLowerCase() },
      }),
    ).toBe(1);
    expect(
      await prisma.customer.count({
        where: { tenantId: tenantBId, email: email.toLowerCase() },
      }),
    ).toBe(1);

    const loginA = await request(app.getHttpServer())
      .post('/api/v1/customer/auth/login')
      .send({ phone: sharedPhone, password: passwordA })
      .expect(200);
    expect(loginA.body.customer.id).toBe(accountA.body.customer.id);
    expect(loginA.body.customer).not.toHaveProperty('tenantId');
    const loginB = await request(app.getHttpServer())
      .post('/api/v1/customer/auth/login')
      .send({ phone: sharedPhone, password: passwordB })
      .expect(200);
    expect(loginB.body.customer.id).toBe(accountB.body.customer.id);
    expect(loginB.body.customer).not.toHaveProperty('tenantId');

    const wrongPassword = await request(app.getHttpServer())
      .post('/api/v1/customer/auth/login')
      .send({ phone: sharedPhone, password: 'WrongPass2026' })
      .expect(401);
    expect(wrongPassword.body.message).toBe('Invalid phone or password');

    const sharedPassword = 'SharedPass2026';
    const sharedHash = await hash(sharedPassword, 12);
    await prisma.customer.updateMany({
      where: {
        id: { in: [accountA.body.customer.id, accountB.body.customer.id] },
      },
      data: { passwordHash: sharedHash },
    });
    const ambiguous = await request(app.getHttpServer())
      .post('/api/v1/customer/auth/login')
      .send({ phone: sharedPhone, password: sharedPassword })
      .expect(401);
    expect(ambiguous.body.message).toBe('Invalid phone or password');
  });

  it('rejects extra tenantId fields and malformed registration input', async () => {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantASlug}/customer/auth/register`)
      .send({
        tenantId: tenantAId,
        email: uniqueEmail('ExtraField'),
        code: '123456',
        phone: nextPhone(),
        password: strongPassword,
      })
      .expect(400);
    expect(response.body.statusCode).toBe(400);

    const weak = await request(app.getHttpServer())
      .post(`/api/v1/storefront/${tenantASlug}/customer/auth/register`)
      .send({
        email: uniqueEmail('Weak'),
        code: '123456',
        phone: nextPhone(),
        password: 'short',
      })
      .expect(400);
    expect(String(weak.body.message)).toContain('密码');

    const badEmail = await sendCode(tenantASlug, 'not-an-email', 400);
    expect(badEmail.body.statusCode).toBe(400);
  });
});
