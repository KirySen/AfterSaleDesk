import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { TenantStatus, UserRole, UserStatus } from '@prisma/client';
import { PrismaService } from '../../../common/database/prisma.service';
import { AccessTokenPayload, AuthenticatedRequest } from '../auth.types';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers['authorization'];
    const bearerMatch = /^Bearer\s+(\S+)$/i.exec(authorization ?? '');

    if (!bearerMatch) {
      throw new UnauthorizedException('Bearer access token is required');
    }
    const token = bearerMatch[1];

    let payload: AccessTokenPayload;
    try {
      payload =
        await this.jwtService.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    if (
      typeof payload.sub !== 'string' ||
      typeof payload.tenantId !== 'string' ||
      !Object.values(UserRole).includes(payload.role)
    ) {
      throw new UnauthorizedException('Invalid access token payload');
    }

    // Reload membership to apply disabled-user, suspended-tenant and role
    // changes immediately instead of waiting for the access token to expire.
    const user = await this.prisma.withTenant(payload.tenantId, () =>
      this.prisma.user.findFirst({
        where: {
          id: payload.sub,
          tenantId: payload.tenantId,
          status: UserStatus.ACTIVE,
          tenant: { status: TenantStatus.ACTIVE },
        },
        select: {
          id: true,
          tenantId: true,
          email: true,
          role: true,
        },
      }),
    );

    if (!user || user.role !== payload.role) {
      throw new UnauthorizedException('User is no longer authorized');
    }

    request.user = user;
    return true;
  }
}
