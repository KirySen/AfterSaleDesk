import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  CustomerStatus,
  Prisma,
  TenantStatus,
} from '@prisma/client';
import { compare, hash } from 'bcryptjs';
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import { PrismaService } from '../../common/database/prisma.service';
import { MailService } from '../../common/mail/mail.service';
import { LoginRateLimitService } from '../../common/security/login-rate-limit.service';
import { CustomerLoginDto } from './dto/customer-login.dto';
import {
  CustomerEmailCodeDto,
  CustomerRegisterDto,
} from './dto/customer-registration.dto';
import { EmailVerificationRateLimitService } from './email-verification-rate-limit.service';
import { CustomerTokenPayload } from './customer.types';

const DUMMY_CUSTOMER_PASSWORD_HASH =
  '$2b$12$RvdpnzLgiC1oDovSFIwJ8.7x80sIRUnv6EspUmh1zsc32iO6JDmxi';
const VERIFICATION_PURPOSE = 'REGISTER';
const DEFAULT_CODE_TTL_SECONDS = 600;
const DEFAULT_RESEND_COOLDOWN_SECONDS = 60;
const DEFAULT_MAX_ATTEMPTS = 5;
const PASSWORD_HASH_ROUNDS = 12;

interface ActiveTenantRef {
  id: string;
  name: string;
  slug: string;
}

interface RegisterError {
  kind: 'error';
  code: string;
  message: string;
  status: number;
}

interface RegisterSuccess {
  kind: 'ok';
  customer: {
    id: string;
    tenantId: string;
    name: string;
    phone: string;
    email: string;
  };
}

@Injectable()
export class CustomerAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly loginRateLimit: LoginRateLimitService,
    private readonly mailService: MailService,
    private readonly verificationRateLimit: EmailVerificationRateLimitService,
  ) {}

  async login(input: CustomerLoginDto) {
    const identity = input.phone;
    await this.loginRateLimit.consume('customer', identity);

    const customers = await this.prisma.customer.findMany({
      where: {
        phone: input.phone,
        status: CustomerStatus.ACTIVE,
        passwordHash: { not: null },
        tenant: { status: TenantStatus.ACTIVE },
      },
      select: {
        id: true,
        tenantId: true,
        name: true,
        phone: true,
        email: true,
        passwordHash: true,
      },
    });
    const passwordWithinBcryptLimit =
      Buffer.byteLength(input.password, 'utf8') <= 72;
    if (!customers.length) {
      await compare(input.password, DUMMY_CUSTOMER_PASSWORD_HASH);
    }
    const matches = await Promise.all(
      customers.map(async (customer) => ({
        customer,
        matches: await compare(
          input.password,
          customer.passwordHash && passwordWithinBcryptLimit
            ? customer.passwordHash
            : DUMMY_CUSTOMER_PASSWORD_HASH,
        ),
      })),
    );
    const validCustomers = matches
      .filter((entry) => entry.matches)
      .map((entry) => entry.customer);

    // A phone can exist in multiple tenants. The password must identify one
    // account uniquely; never guess which merchant the customer intended.
    if (
      !passwordWithinBcryptLimit ||
      validCustomers.length !== 1 ||
      !validCustomers[0]?.phone
    ) {
      throw new UnauthorizedException('Invalid phone or password');
    }

    const customer = validCustomers[0];
    await this.loginRateLimit.reset('customer', identity);
    return this.prisma.withTenant(customer.tenantId, () =>
      this.issueSession({
        id: customer.id,
        tenantId: customer.tenantId,
        name: customer.name,
        phone: customer.phone!,
        email: customer.email ?? null,
      }),
    );
  }

  async sendRegistrationCode(
    tenantRef: string,
    input: CustomerEmailCodeDto,
    ip: string,
  ) {
    const tenant = await this.resolveActiveTenant(tenantRef);
    const email = this.normalizeEmail(input.email);
    const now = new Date();
    const ttlSeconds = this.positiveIntegerConfig(
      'EMAIL_CODE_TTL_SECONDS',
      DEFAULT_CODE_TTL_SECONDS,
      60,
      3600,
    );
    const cooldownSeconds = this.positiveIntegerConfig(
      'EMAIL_CODE_COOLDOWN_SECONDS',
      DEFAULT_RESEND_COOLDOWN_SECONDS,
      0,
      900,
    );
    const maxAttempts = this.positiveIntegerConfig(
      'EMAIL_CODE_MAX_ATTEMPTS',
      DEFAULT_MAX_ATTEMPTS,
      1,
      10,
    );

    await this.verificationRateLimit.consume('email-code:ip', ip || 'unknown');
    await this.verificationRateLimit.consume(
      'email-code:tenant-email',
      `${tenant.id}:${email}`,
    );

    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const codeHash = this.hashVerificationCode(
      tenant.id,
      email,
      VERIFICATION_PURPOSE,
      code,
    );

    const challengeId = await this.prisma.withTenant(tenant.id, async () => {
      const existing = await this.prisma.customer.findFirst({
        where: { tenantId: tenant.id, email },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException({
          code: 'EMAIL_ALREADY_REGISTERED',
          message: '该邮箱已在当前商城注册，请直接登录',
        });
      }

      const latest = await this.prisma.customerEmailVerification.findFirst({
        where: {
          tenantId: tenant.id,
          email,
          purpose: VERIFICATION_PURPOSE,
        },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      if (
        latest &&
        cooldownSeconds > 0 &&
        now.getTime() - latest.createdAt.getTime() < cooldownSeconds * 1000
      ) {
        throw new HttpException(
          {
            code: 'EMAIL_CODE_COOLDOWN',
            message: '验证码发送过于频繁，请稍后再试',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      await this.prisma.customerEmailVerification.updateMany({
        where: {
          tenantId: tenant.id,
          email,
          purpose: VERIFICATION_PURPOSE,
          consumedAt: null,
          invalidatedAt: null,
        },
        data: { invalidatedAt: now },
      });
      const challenge = await this.prisma.customerEmailVerification.create({
        data: {
          tenantId: tenant.id,
          email,
          purpose: VERIFICATION_PURPOSE,
          codeHash,
          expiresAt: new Date(now.getTime() + ttlSeconds * 1000),
          maxAttempts,
          lastSentAt: now,
        },
        select: { id: true },
      });
      return challenge.id;
    });

    const minutes = Math.max(1, Math.round(ttlSeconds / 60));
    try {
      await this.mailService.send({
        to: email,
        subject: `【${tenant.name}】注册邮箱验证码`,
        text: [
          `您正在 ${tenant.name} 品牌商城注册会员账户。`,
          '',
          `邮箱验证码：${code}`,
          '',
          `验证码 ${minutes} 分钟内有效，仅可使用一次。`,
          '如非本人操作，请忽略本邮件。',
        ].join('\n'),
      });
    } catch (error) {
      // Remove the unsent challenge so the customer can retry once mail is fixed.
      await this.prisma
        .withTenant(tenant.id, () =>
          this.prisma.customerEmailVerification.deleteMany({
            where: { id: challengeId },
          }),
        )
        .catch(() => undefined);
      throw error;
    }

    return {
      success: true,
      expiresInSeconds: ttlSeconds,
      resendAfterSeconds: cooldownSeconds,
    };
  }

  async register(
    tenantRef: string,
    input: CustomerRegisterDto,
    ip: string,
  ) {
    const tenant = await this.resolveActiveTenant(tenantRef);
    const email = this.normalizeEmail(input.email);
    const phone = input.phone.trim();
    const name =
      input.name?.trim() ||
      email.split('@')[0]?.slice(0, 60) ||
      '品牌会员';

    if (Buffer.byteLength(input.password, 'utf8') > 72) {
      throw new BadRequestException({
        code: 'WEAK_PASSWORD',
        message: '密码过长，请控制在 72 字节以内',
      });
    }

    await this.verificationRateLimit.consume('register:ip', ip || 'unknown');
    const now = new Date();

    let result: RegisterSuccess | RegisterError;
    try {
      result = await this.prisma.withTenant(tenant.id, async () => {
        const challenge = await this.prisma.customerEmailVerification.findFirst(
          {
            where: {
              tenantId: tenant.id,
              email,
              purpose: VERIFICATION_PURPOSE,
              consumedAt: null,
              invalidatedAt: null,
            },
            orderBy: { createdAt: 'desc' },
          },
        );
        if (!challenge) {
          return this.registerError(
            'EMAIL_CODE_INVALID',
            '验证码无效或已使用，请重新获取',
            HttpStatus.BAD_REQUEST,
          );
        }
        if (challenge.expiresAt <= now) {
          await this.prisma.customerEmailVerification.updateMany({
            where: {
              id: challenge.id,
              consumedAt: null,
              invalidatedAt: null,
            },
            data: { invalidatedAt: now },
          });
          return this.registerError(
            'EMAIL_CODE_EXPIRED',
            '邮箱验证码已过期，请重新获取',
            HttpStatus.BAD_REQUEST,
          );
        }
        if (challenge.attempts >= challenge.maxAttempts) {
          await this.prisma.customerEmailVerification.updateMany({
            where: { id: challenge.id, invalidatedAt: null },
            data: { invalidatedAt: now },
          });
          return this.registerError(
            'EMAIL_CODE_ATTEMPTS_EXCEEDED',
            '验证码尝试次数过多，请重新获取',
            HttpStatus.BAD_REQUEST,
          );
        }

        const expectedHash = this.hashVerificationCode(
          tenant.id,
          email,
          VERIFICATION_PURPOSE,
          input.code.trim(),
        );
        if (!this.codesMatch(expectedHash, challenge.codeHash)) {
          const attempts = challenge.attempts + 1;
          const exhausted = attempts >= challenge.maxAttempts;
          await this.prisma.customerEmailVerification.updateMany({
            where: {
              id: challenge.id,
              consumedAt: null,
              invalidatedAt: null,
            },
            data: {
              attempts,
              ...(exhausted ? { invalidatedAt: now } : {}),
            },
          });
          return exhausted
            ? this.registerError(
                'EMAIL_CODE_ATTEMPTS_EXCEEDED',
                '验证码尝试次数过多，请重新获取',
                HttpStatus.BAD_REQUEST,
              )
            : this.registerError(
                'EMAIL_CODE_INVALID',
                '邮箱验证码不正确',
                HttpStatus.BAD_REQUEST,
              );
        }

        const duplicate = await this.prisma.customer.findFirst({
          where: {
            tenantId: tenant.id,
            OR: [{ phone }, { email }],
          },
          select: { id: true },
        });
        if (duplicate) {
          return this.registerError(
            'ACCOUNT_ALREADY_EXISTS',
            '该手机号或邮箱已在当前商城注册，请直接登录',
            HttpStatus.CONFLICT,
          );
        }

        const passwordHash = await hash(
          input.password,
          PASSWORD_HASH_ROUNDS,
        );
        // PrismaService tenant context runs inside one transaction, and the
        // conditional consume below guarantees one-time use even on replay.
        const consumed = await this.prisma.customerEmailVerification.updateMany(
          {
            where: {
              id: challenge.id,
              consumedAt: null,
              invalidatedAt: null,
              expiresAt: { gt: now },
            },
            data: { consumedAt: now },
          },
        );
        if (consumed.count !== 1) {
          return this.registerError(
            'EMAIL_CODE_INVALID',
            '验证码无效或已使用，请重新获取',
            HttpStatus.BAD_REQUEST,
          );
        }

        const customer = await this.prisma.customer.create({
          data: {
            tenantId: tenant.id,
            name,
            phone,
            email,
            emailVerifiedAt: now,
            passwordHash,
            status: CustomerStatus.ACTIVE,
          },
          select: {
            id: true,
            tenantId: true,
            name: true,
            phone: true,
            email: true,
          },
        });
        await this.prisma.auditLog.create({
          data: {
            tenantId: tenant.id,
            actorId: customer.id,
            actorType: 'CUSTOMER',
            action: 'CUSTOMER_REGISTERED',
            entityType: 'CUSTOMER',
            entityId: customer.id,
            metadata: { emailVerified: true },
          },
        });
        return {
          kind: 'ok',
          customer: {
            ...customer,
            phone: customer.phone!,
            email: customer.email!,
          },
        };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException({
          code: 'ACCOUNT_ALREADY_EXISTS',
          message: '该手机号或邮箱已在当前商城注册，请直接登录',
        });
      }
      throw error;
    }

    if (result.kind === 'error') {
      if (result.status === HttpStatus.CONFLICT) {
        throw new ConflictException({
          code: result.code,
          message: result.message,
        });
      }
      throw new BadRequestException({
        code: result.code,
        message: result.message,
      });
    }

    return this.issueSession({
      id: result.customer.id,
      tenantId: result.customer.tenantId,
      name: result.customer.name,
      phone: result.customer.phone,
      email: result.customer.email,
    });
  }

  async refresh(rawToken: string) {
    const stored = await this.prisma.customerRefreshToken.findUnique({
      where: { tokenHash: this.hashRefreshToken(rawToken) },
      include: { customer: { include: { tenant: true } } },
    });
    if (!stored) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    return this.prisma.withTenant(stored.customer.tenantId, async () => {
      const now = new Date();
      if (stored.revokedAt || stored.expiresAt <= now) {
        if (stored.revokedAt) {
          await this.revokeAllActiveTokens(stored.customerId);
        }
        throw new UnauthorizedException('Invalid or expired refresh token');
      }
      if (
        stored.customer.status !== CustomerStatus.ACTIVE ||
        stored.customer.tenant.status !== TenantStatus.ACTIVE ||
        !stored.customer.phone
      ) {
        await this.revokeAllActiveTokens(stored.customerId);
        throw new UnauthorizedException('Customer account is no longer active');
      }

      const result = await this.prisma.$transaction(async (tx) => {
        const rotation = await tx.customerRefreshToken.updateMany({
          where: {
            id: stored.id,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { revokedAt: now },
        });
        if (rotation.count !== 1) return null;
        return this.createSession(tx, {
          id: stored.customer.id,
          tenantId: stored.customer.tenantId,
          name: stored.customer.name,
          phone: stored.customer.phone!,
          email: stored.customer.email ?? null,
        });
      });

      if (!result) {
        await this.revokeAllActiveTokens(stored.customerId);
        throw new ConflictException('Refresh token was already used');
      }
      return result;
    });
  }

  async logout(rawToken: string) {
    const stored = await this.prisma.customerRefreshToken.findUnique({
      where: { tokenHash: this.hashRefreshToken(rawToken) },
      select: {
        id: true,
        revokedAt: true,
        customer: { select: { tenantId: true } },
      },
    });
    if (!stored) throw new UnauthorizedException('Invalid refresh token');
    return this.prisma.withTenant(stored.customer.tenantId, async () => {
      if (!stored.revokedAt) {
        await this.prisma.customerRefreshToken.updateMany({
          where: { id: stored.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return { success: true };
    });
  }

  private async issueSession(customer: {
    id: string;
    tenantId: string;
    name: string;
    phone: string;
    email: string | null;
  }) {
    return this.createSession(this.prisma, customer);
  }

  private async createSession(
    db: Pick<Prisma.TransactionClient, 'customerRefreshToken'>,
    customer: {
      id: string;
      tenantId: string;
      name: string;
      phone: string;
      email?: string | null;
    },
  ) {
    const payload: CustomerTokenPayload = {
      sub: customer.id,
      tenantId: customer.tenantId,
      type: 'CUSTOMER',
    };
    const accessToken = await this.jwtService.signAsync(payload);
    const decoded = this.jwtService.decode(accessToken);
    const expiresIn =
      typeof decoded === 'object' && decoded?.exp && decoded?.iat
        ? decoded.exp - decoded.iat
        : 900;

    const refreshToken = randomBytes(32).toString('base64url');
    const refreshTtlSeconds = Number(
      this.config.get('REFRESH_TOKEN_TTL_SECONDS', 604800),
    );
    await db.customerRefreshToken.create({
      data: {
        customerId: customer.id,
        tokenHash: this.hashRefreshToken(refreshToken),
        expiresAt: new Date(Date.now() + refreshTtlSeconds * 1000),
      },
    });

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer' as const,
      expiresIn,
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        email: customer.email ?? null,
      },
    };
  }

  private async resolveActiveTenant(
    tenantRef: string,
  ): Promise<ActiveTenantRef> {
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
    return tenant;
  }

  private normalizeEmail(email: string) {
    return email.trim().toLowerCase();
  }

  private verificationSecret() {
    const dedicated =
      this.config.get<string>('EMAIL_VERIFICATION_SECRET')?.trim() ?? '';
    const fallback =
      this.config.get<string>('JWT_ACCESS_SECRET')?.trim() ?? '';
    const secret = dedicated || fallback;
    if (!secret) {
      throw new Error(
        'EMAIL_VERIFICATION_SECRET or JWT_ACCESS_SECRET must be configured',
      );
    }
    return secret;
  }

  private hashVerificationCode(
    tenantId: string,
    email: string,
    purpose: string,
    code: string,
  ) {
    return createHmac('sha256', this.verificationSecret())
      .update(`${tenantId}\n${email}\n${purpose}\n${code}`)
      .digest('hex');
  }

  private codesMatch(expectedHash: string, storedHash: string) {
    const left = Buffer.from(expectedHash, 'hex');
    const right = Buffer.from(storedHash, 'hex');
    return (
      left.length > 0 &&
      left.length === right.length &&
      timingSafeEqual(left, right)
    );
  }

  private positiveIntegerConfig(
    key: string,
    fallback: number,
    minimum: number,
    maximum: number,
  ) {
    const raw = this.config.get<string | number>(key);
    const value = raw === undefined || raw === null || raw === ''
      ? fallback
      : Number(raw);
    if (!Number.isInteger(value) || value < minimum || value > maximum) {
      return fallback;
    }
    return value;
  }

  private registerError(
    code: string,
    message: string,
    status: number,
  ): RegisterError {
    return { kind: 'error', code, message, status };
  }

  private hashRefreshToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private async revokeAllActiveTokens(customerId: string) {
    await this.prisma.customerRefreshToken.updateMany({
      where: { customerId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
