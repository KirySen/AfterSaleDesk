import {
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import { compare } from 'bcryptjs';
import { PrismaService } from '../../common/database/prisma.service';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';

jest.mock('bcryptjs', () => ({
  compare: jest.fn(),
}));

describe('AuthService', () => {
  const findFirst = jest.fn();
  const signAsync = jest.fn();
  const decode = jest.fn();
  const refreshFindUnique = jest.fn();
  const refreshCreate = jest.fn();
  const refreshUpdateMany = jest.fn();
  const txRefreshCreate = jest.fn();
  const txRefreshUpdateMany = jest.fn();
  const transaction = jest.fn();
  const consumeRateLimit = jest.fn();
  const resetRateLimit = jest.fn();
  let service: AuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    const tx = {
      refreshToken: {
        create: txRefreshCreate,
        updateMany: txRefreshUpdateMany,
      },
    };
    transaction.mockImplementation(
      (callback: (client: typeof tx) => unknown) => callback(tx),
    );
    service = new AuthService(
      {
        user: { findFirst },
        refreshToken: {
          findUnique: refreshFindUnique,
          create: refreshCreate,
          updateMany: refreshUpdateMany,
        },
        $transaction: transaction,
        withTenant: async (_tenantId: string, work: () => unknown) => work(),
      } as unknown as PrismaService,
      { signAsync, decode } as unknown as JwtService,
      { get: jest.fn().mockReturnValue(604800) } as never,
      {
        consume: consumeRateLimit,
        reset: resetRateLimit,
      } as never,
    );
    signAsync.mockResolvedValue('signed-access-token');
    decode.mockReturnValue({ iat: 100, exp: 1000 });
    refreshCreate.mockResolvedValue({});
    txRefreshCreate.mockResolvedValue({});
    txRefreshUpdateMany.mockResolvedValue({ count: 1 });
  });

  const input: LoginDto = {
    tenantId: 'tenant-1',
    email: '  Agent@Example.com ',
    password: 'valid-password',
  };

  it('authenticates an active employee within the selected tenant', async () => {
    findFirst.mockResolvedValue({
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'agent@example.com',
      passwordHash: 'stored-hash',
      role: UserRole.AGENT,
    });
    (compare as jest.Mock).mockResolvedValue(true);

    await expect(service.login(input)).resolves.toMatchObject({
      accessToken: 'signed-access-token',
      refreshToken: expect.any(String),
      tokenType: 'Bearer',
      expiresIn: 900,
      user: {
        id: 'user-1',
        tenantId: 'tenant-1',
        email: 'agent@example.com',
        role: UserRole.AGENT,
      },
    });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-1',
          email: 'agent@example.com',
        }),
      }),
    );
    expect(signAsync).toHaveBeenCalledWith({
      sub: 'user-1',
      tenantId: 'tenant-1',
      role: UserRole.AGENT,
    });
    expect(refreshCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        expiresAt: expect.any(Date),
      }),
    });
    expect(consumeRateLimit).toHaveBeenCalledWith(
      'employee',
      'tenant-1:agent@example.com',
    );
    expect(resetRateLimit).toHaveBeenCalledWith(
      'employee',
      'tenant-1:agent@example.com',
    );
  });

  it('does not disclose whether an employee exists', async () => {
    findFirst.mockResolvedValue(null);
    (compare as jest.Mock).mockResolvedValue(false);

    await expect(service.login(input)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(compare).toHaveBeenCalled();
    expect(signAsync).not.toHaveBeenCalled();
  });

  it('rejects a wrong password with the same authentication error', async () => {
    findFirst.mockResolvedValue({
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'agent@example.com',
      passwordHash: 'stored-hash',
      role: UserRole.AGENT,
    });
    (compare as jest.Mock).mockResolvedValue(false);

    await expect(service.login(input)).rejects.toThrow(
      'Invalid tenant, email or password',
    );
    expect(signAsync).not.toHaveBeenCalled();
  });

  it('rotates a valid refresh token and persists only a hash', async () => {
    refreshFindUnique.mockResolvedValue({
      id: 'refresh-1',
      userId: 'user-1',
      tokenHash: 'stored-hash',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      user: {
        id: 'user-1',
        tenantId: 'tenant-1',
        email: 'agent@example.com',
        role: UserRole.AGENT,
        status: 'ACTIVE',
        tenant: { status: 'ACTIVE' },
      },
    });

    const result = await service.refresh('raw-refresh-token-that-is-long-enough');

    expect(result.refreshToken).not.toBe(
      'raw-refresh-token-that-is-long-enough',
    );
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(txRefreshUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'refresh-1',
          revokedAt: null,
        }),
        data: { revokedAt: expect.any(Date) },
      }),
    );
    expect(txRefreshCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    });
  });

  it('revokes remaining sessions when a refresh token is replayed', async () => {
    refreshFindUnique.mockResolvedValue({
      id: 'refresh-1',
      userId: 'user-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      user: {
        id: 'user-1',
        tenantId: 'tenant-1',
        email: 'agent@example.com',
        role: UserRole.AGENT,
        status: 'ACTIVE',
        tenant: { status: 'ACTIVE' },
      },
    });
    txRefreshUpdateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.refresh('replayed-refresh-token-that-is-long'),
    ).rejects.toThrow(ConflictException);
    expect(refreshUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', revokedAt: null },
      }),
    );
  });

  it('revokes the refresh token presented at logout', async () => {
    refreshFindUnique.mockResolvedValue({
      id: 'refresh-1',
      userId: 'user-1',
      revokedAt: null,
      user: { tenantId: 'tenant-1' },
    });
    refreshUpdateMany.mockResolvedValue({ count: 1 });

    await expect(
      service.logout('user-refresh-token-that-is-long'),
    ).resolves.toEqual({ success: true });
    expect(refreshUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'refresh-1', revokedAt: null },
      }),
    );
  });
});
