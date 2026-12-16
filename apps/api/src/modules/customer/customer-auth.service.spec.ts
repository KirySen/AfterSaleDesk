import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { CustomerStatus } from '@prisma/client';
import { compare } from 'bcryptjs';
import { PrismaService } from '../../common/database/prisma.service';
import { CustomerAuthService } from './customer-auth.service';
import { createHash } from 'node:crypto';

jest.mock('bcryptjs', () => ({
  compare: jest.fn(),
}));

describe('CustomerAuthService', () => {
  const findFirst = jest.fn();
  const signAsync = jest.fn();
  const decode = jest.fn();
  const findRefresh = jest.fn();
  const revokeRefresh = jest.fn();
  const createRefresh = jest.fn();
  const rotateRefresh = jest.fn();
  const transaction = jest.fn();
  const consumeRateLimit = jest.fn();
  const resetRateLimit = jest.fn();
  let service: CustomerAuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    transaction.mockImplementation(
      (callback: (tx: { customerRefreshToken: object }) => unknown) =>
        callback({
          customerRefreshToken: {
            updateMany: rotateRefresh,
            create: createRefresh,
          },
        }),
    );
    createRefresh.mockResolvedValue({});
    service = new CustomerAuthService(
      {
        customer: { findFirst },
        customerRefreshToken: {
          findUnique: findRefresh,
          updateMany: revokeRefresh,
          create: createRefresh,
        },
        $transaction: transaction,
        withTenant: async (_tenantId: string, work: () => unknown) => work(),
      } as unknown as PrismaService,
      { signAsync, decode } as unknown as JwtService,
      {
        get: (_key: string, defaultValue: unknown) => defaultValue,
      } as unknown as ConfigService,
      {
        consume: consumeRateLimit,
        reset: resetRateLimit,
      } as never,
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

    const session = await service.login({
      tenantId: 'tenant-1',
      phone: '+15555550100',
      password: 'valid-customer-password',
    });

    expect(session).toMatchObject({
      accessToken: 'customer-token',
      refreshToken: expect.any(String),
      customer: { id: 'customer-1', tenantId: 'tenant-1' },
    });
    expect(createRefresh).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customerId: 'customer-1',
          tokenHash: createHash('sha256')
            .update(session.refreshToken)
            .digest('hex'),
        }),
      }),
    );
    expect(signAsync).toHaveBeenCalledWith({
      sub: 'customer-1',
      tenantId: 'tenant-1',
      type: 'CUSTOMER',
    });
    expect(consumeRateLimit).toHaveBeenCalledWith(
      'customer',
      'tenant-1:+15555550100',
    );
    expect(resetRateLimit).toHaveBeenCalledWith(
      'customer',
      'tenant-1:+15555550100',
    );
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

  it('rotates a customer refresh token transactionally', async () => {
    findRefresh.mockResolvedValue({
      id: 'refresh-1',
      customerId: 'customer-1',
      tokenHash: 'stored-hash',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      customer: {
        id: 'customer-1',
        tenantId: 'tenant-1',
        name: 'Customer',
        phone: '+15555550100',
        status: CustomerStatus.ACTIVE,
        tenant: { status: 'ACTIVE' },
      },
    });
    rotateRefresh.mockResolvedValue({ count: 1 });

    await expect(service.refresh('old-refresh-token')).resolves.toMatchObject({
      accessToken: 'customer-token',
      customer: { id: 'customer-1' },
    });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(rotateRefresh).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'refresh-1',
          revokedAt: null,
        }),
      }),
    );
    expect(createRefresh).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customerId: 'customer-1',
          tokenHash: expect.any(String),
        }),
      }),
    );
  });

  it('revokes customer sessions when an already-rotated token is replayed', async () => {
    findRefresh.mockResolvedValue({
      id: 'refresh-old',
      customerId: 'customer-1',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: new Date(),
      customer: {
        id: 'customer-1',
        tenantId: 'tenant-1',
        name: 'Customer',
        phone: '+15555550100',
        status: CustomerStatus.ACTIVE,
        tenant: { status: 'ACTIVE' },
      },
    });
    revokeRefresh.mockResolvedValue({ count: 2 });

    await expect(service.refresh('replayed-token')).rejects.toThrow(
      UnauthorizedException,
    );
    expect(revokeRefresh).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { customerId: 'customer-1', revokedAt: null },
      }),
    );
  });

  it('revokes the selected customer refresh token on logout', async () => {
    findRefresh.mockResolvedValue({
      id: 'refresh-1',
      revokedAt: null,
      customer: { tenantId: 'tenant-1' },
    });
    revokeRefresh.mockResolvedValue({ count: 1 });

    await expect(service.logout('refresh-token')).resolves.toEqual({
      success: true,
    });
    expect(revokeRefresh).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'refresh-1', revokedAt: null },
      }),
    );
  });
});
