import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { CustomerStatus } from '@prisma/client';
import { compare } from 'bcryptjs';
import { PrismaService } from '../../common/database/prisma.service';
import { CustomerAuthService } from './customer-auth.service';

jest.mock('bcryptjs', () => ({
  compare: jest.fn(),
}));

describe('CustomerAuthService', () => {
  const findFirst = jest.fn();
  const signAsync = jest.fn();
  const decode = jest.fn();
  let service: CustomerAuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new CustomerAuthService(
      { customer: { findFirst } } as unknown as PrismaService,
      { signAsync, decode } as unknown as JwtService,
    );
    signAsync.mockResolvedValue('customer-token');
    decode.mockReturnValue({ iat: 100, exp: 1000 });
  });

  it('creates a customer-only token after tenant-scoped password validation', async () => {
    findFirst.mockResolvedValue({
      id: 'customer-1',
      tenantId: 'tenant-1',
      name: 'Customer',
      phone: '+15555550100',
      passwordHash: 'password-hash',
    });
    (compare as jest.Mock).mockResolvedValue(true);

    await expect(
      service.login({
        tenantId: 'tenant-1',
        phone: '+15555550100',
        password: 'valid-customer-password',
      }),
    ).resolves.toMatchObject({
      accessToken: 'customer-token',
      customer: { id: 'customer-1', tenantId: 'tenant-1' },
    });
    expect(signAsync).toHaveBeenCalledWith({
      sub: 'customer-1',
      tenantId: 'tenant-1',
      type: 'CUSTOMER',
    });
  });

  it('rejects unknown customers without revealing account existence', async () => {
    findFirst.mockResolvedValue(null);
    (compare as jest.Mock).mockResolvedValue(false);

    await expect(
      service.login({
        tenantId: 'tenant-1',
        phone: '+15555550100',
        password: 'valid-customer-password',
      }),
    ).rejects.toThrow(UnauthorizedException);
    expect(compare).toHaveBeenCalled();
    expect(signAsync).not.toHaveBeenCalled();
  });
});
