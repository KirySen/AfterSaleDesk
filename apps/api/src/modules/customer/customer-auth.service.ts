import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  CustomerStatus,
  Prisma,
  TenantStatus,
} from '@prisma/client';
import { compare } from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/database/prisma.service';
import { LoginRateLimitService } from '../../common/security/login-rate-limit.service';
import { CustomerLoginDto } from './dto/customer-login.dto';
import { CustomerTokenPayload } from './customer.types';

const DUMMY_CUSTOMER_PASSWORD_HASH =
  '$2b$12$RvdpnzLgiC1oDovSFIwJ8.7x80sIRUnv6EspUmh1zsc32iO6JDmxi';

@Injectable()
export class CustomerAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly loginRateLimit: LoginRateLimitService,
  ) {}

  async login(input: CustomerLoginDto) {
    const identity = `${input.tenantId}:${input.phone}`;
    await this.loginRateLimit.consume('customer', identity);

    return this.prisma.withTenant(input.tenantId, async () => {
      const customer = await this.prisma.customer.findFirst({
        where: {
          tenantId: input.tenantId,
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
          passwordHash: true,
        },
      });
      const passwordWithinBcryptLimit =
        Buffer.byteLength(input.password, 'utf8') <= 72;
      const passwordMatches = await compare(
        input.password,
        customer?.passwordHash && passwordWithinBcryptLimit
          ? customer.passwordHash
          : DUMMY_CUSTOMER_PASSWORD_HASH,
      );

      if (
        !customer ||
        !customer.phone ||
        !passwordWithinBcryptLimit ||
        !passwordMatches
      ) {
        throw new UnauthorizedException('Invalid tenant, phone or password');
      }

      await this.loginRateLimit.reset('customer', identity);
      return this.issueSession({
        id: customer.id,
        tenantId: customer.tenantId,
        name: customer.name,
        phone: customer.phone,
      });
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
        tenantId: customer.tenantId,
        name: customer.name,
        phone: customer.phone,
      },
    };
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
