import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, TenantStatus, UserRole, UserStatus } from '@prisma/client';
import { compare } from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/database/prisma.service';
import { LoginRateLimitService } from '../../common/security/login-rate-limit.service';
import { LoginDto } from './dto/login.dto';
import { AccessTokenPayload } from './auth.types';

const DUMMY_PASSWORD_HASH =
  '$2b$12$RvdpnzLgiC1oDovSFIwJ8.7x80sIRUnv6EspUmh1zsc32iO6JDmxi';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly loginRateLimit: LoginRateLimitService,
  ) {}

  async login(input: LoginDto) {
    const email = input.email.trim().toLowerCase();
    const identity = `${input.tenantId}:${email}`;
    await this.loginRateLimit.consume('employee', identity);

    return this.prisma.withTenant(input.tenantId, async () => {
      const user = await this.prisma.user.findFirst({
        where: {
          tenantId: input.tenantId,
          email,
          status: UserStatus.ACTIVE,
          tenant: { status: TenantStatus.ACTIVE },
        },
        select: {
          id: true,
          tenantId: true,
          email: true,
          passwordHash: true,
          role: true,
        },
      });

      // Keep the response identical for unknown accounts and wrong passwords.
      const passwordWithinBcryptLimit =
        Buffer.byteLength(input.password, 'utf8') <= 72;
      const passwordMatches = await compare(
        input.password,
        user && passwordWithinBcryptLimit
          ? user.passwordHash
          : DUMMY_PASSWORD_HASH,
      );
      if (!user || !passwordWithinBcryptLimit || !passwordMatches) {
        throw new UnauthorizedException('Invalid tenant, email or password');
      }

      await this.loginRateLimit.reset('employee', identity);
      return this.issueSession(user);
    });
  }

  async refresh(rawToken: string) {
    const tokenHash = this.hashRefreshToken(rawToken);
    // Refresh tokens are opaque global credentials. Resolve the owning tenant
    // through the owner connection, then perform all mutations under RLS.
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { include: { tenant: true } } },
    });
    if (!stored) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    return this.prisma.withTenant(stored.user.tenantId, async () => {
      const now = new Date();
      if (stored.revokedAt || stored.expiresAt <= now) {
        if (stored.revokedAt) {
          await this.revokeAllActiveTokens(stored.userId);
        }
        throw new UnauthorizedException('Invalid or expired refresh token');
      }
      if (
        stored.user.status !== UserStatus.ACTIVE ||
        stored.user.tenant.status !== TenantStatus.ACTIVE
      ) {
        await this.revokeAllActiveTokens(stored.userId);
        throw new UnauthorizedException('User is no longer authorized');
      }

      const result = await this.prisma.$transaction(async (tx) => {
        const rotation = await tx.refreshToken.updateMany({
          where: {
            id: stored.id,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { revokedAt: now },
        });
        if (rotation.count !== 1) {
          return null;
        }

        return this.createSession(tx, stored.user);
      });

      if (!result) {
        await this.revokeAllActiveTokens(stored.userId);
        throw new ConflictException('Refresh token was already used');
      }
      return result;
    });
  }

  async logout(rawToken: string) {
    const tokenHash = this.hashRefreshToken(rawToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        revokedAt: true,
        user: { select: { tenantId: true } },
      },
    });
    if (!stored) throw new UnauthorizedException('Invalid refresh token');
    return this.prisma.withTenant(stored.user.tenantId, async () => {
      if (!stored.revokedAt) {
        await this.prisma.refreshToken.updateMany({
          where: { id: stored.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return { success: true };
    });
  }

  private async issueSession(user: {
    id: string;
    tenantId: string;
    email: string;
    role: UserRole;
  }) {
    return this.createSession(this.prisma, user);
  }

  private async createSession(
    db: Pick<Prisma.TransactionClient, 'refreshToken'>,
    user: {
      id: string;
      tenantId: string;
      email: string;
      role: UserRole;
    },
  ) {
    const payload: AccessTokenPayload = {
      sub: user.id,
      tenantId: user.tenantId,
      role: user.role,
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
    await db.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: this.hashRefreshToken(refreshToken),
        expiresAt: new Date(Date.now() + refreshTtlSeconds * 1000),
      },
    });

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer' as const,
      expiresIn,
      user: {
        id: user.id,
        tenantId: user.tenantId,
        email: user.email,
        role: user.role,
      },
    };
  }

  private hashRefreshToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private async revokeAllActiveTokens(userId: string) {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  getProfile(user: {
    id: string;
    tenantId: string;
    email: string;
    role: UserRole;
  }) {
    return user;
  }
}
