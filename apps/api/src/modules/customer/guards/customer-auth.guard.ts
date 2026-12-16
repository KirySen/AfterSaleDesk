import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { CustomerStatus, TenantStatus } from '@prisma/client';
import { PrismaService } from '../../../common/database/prisma.service';
import { CustomerRequest, CustomerTokenPayload } from '../customer.types';

@Injectable()
export class CustomerAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<CustomerRequest>();
    const match = /^Bearer\s+(\S+)$/i.exec(
      request.headers.authorization ?? '',
    );
    if (!match) {
      throw new UnauthorizedException('Bearer customer token is required');
    }

    let payload: CustomerTokenPayload;
    try {
      payload =
        await this.jwtService.verifyAsync<CustomerTokenPayload>(match[1]);
    } catch {
      throw new UnauthorizedException('Invalid or expired customer token');
    }

    if (
      payload.type !== 'CUSTOMER' ||
      typeof payload.sub !== 'string' ||
      typeof payload.tenantId !== 'string'
    ) {
      throw new UnauthorizedException('Invalid customer token payload');
    }

    const customer = await this.prisma.withTenant(payload.tenantId, () =>
      this.prisma.customer.findFirst({
        where: {
          id: payload.sub,
          tenantId: payload.tenantId,
          status: CustomerStatus.ACTIVE,
          tenant: { status: TenantStatus.ACTIVE },
        },
        select: {
          id: true,
          tenantId: true,
          name: true,
          phone: true,
        },
      }),
    );

    if (!customer?.phone) {
      throw new UnauthorizedException('Customer account is no longer active');
    }
    request.customer = {
      id: customer.id,
      tenantId: customer.tenantId,
      name: customer.name,
      phone: customer.phone,
    };
    return true;
  }
}
