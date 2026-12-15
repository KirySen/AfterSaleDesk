import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  CustomerStatus,
  TenantStatus,
} from '@prisma/client';
import { compare } from 'bcryptjs';
import { PrismaService } from '../../common/database/prisma.service';
import { CustomerLoginDto } from './dto/customer-login.dto';
import { CustomerTokenPayload } from './customer.types';

const DUMMY_CUSTOMER_PASSWORD_HASH =
  '$2b$12$RvdpnzLgiC1oDovSFIwJ8.7x80sIRUnv6EspUmh1zsc32iO6JDmxi';

@Injectable()
export class CustomerAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async login(input: CustomerLoginDto) {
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

    if (!customer?.phone || !passwordWithinBcryptLimit || !passwordMatches) {
      throw new UnauthorizedException('Invalid tenant, phone or password');
    }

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

    return {
      accessToken,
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
}
