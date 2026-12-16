import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../../common/database/prisma.service';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  const verifyAsync = jest.fn();
  const findFirst = jest.fn();
  let guard: JwtAuthGuard;

  beforeEach(() => {
    jest.clearAllMocks();
    guard = new JwtAuthGuard(
      { verifyAsync } as unknown as JwtService,
      {
        user: { findFirst },
        withTenant: async (_tenantId: string, work: () => unknown) => work(),
      } as unknown as PrismaService,
    );
  });

  function executionContext(request: Record<string, unknown>) {
    return {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  }

  it('loads the tenant-scoped employee from the verified token', async () => {
    verifyAsync.mockResolvedValue({
      sub: 'user-1',
      tenantId: 'tenant-1',
      role: UserRole.ADMIN,
    });
    findFirst.mockResolvedValue({
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'admin@example.com',
      role: UserRole.ADMIN,
    });
    const request = {
      headers: { authorization: 'Bearer valid-token' },
    };

    await expect(
      guard.canActivate(executionContext(request)),
    ).resolves.toBe(true);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'user-1',
          tenantId: 'tenant-1',
        }),
      }),
    );
    expect(request).toHaveProperty('user', {
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'admin@example.com',
      role: UserRole.ADMIN,
    });
  });

  it('rejects requests without a bearer token', async () => {
    await expect(
      guard.canActivate(executionContext({ headers: {} })),
    ).rejects.toThrow(UnauthorizedException);
    expect(verifyAsync).not.toHaveBeenCalled();
  });

  it('rejects a token when the employee is disabled or belongs to another tenant', async () => {
    verifyAsync.mockResolvedValue({
      sub: 'user-1',
      tenantId: 'tenant-1',
      role: UserRole.ADMIN,
    });
    findFirst.mockResolvedValue(null);

    await expect(
      guard.canActivate(
        executionContext({
          headers: { authorization: 'Bearer valid-token' },
        }),
      ),
    ).rejects.toThrow(UnauthorizedException);
  });
});
