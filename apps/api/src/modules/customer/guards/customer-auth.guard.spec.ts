import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../../common/database/prisma.service';
import { CustomerAuthGuard } from './customer-auth.guard';

describe('CustomerAuthGuard', () => {
  const verifyAsync = jest.fn();
  const findFirst = jest.fn();
  let guard: CustomerAuthGuard;

  beforeEach(() => {
    jest.clearAllMocks();
    guard = new CustomerAuthGuard(
      { verifyAsync } as unknown as JwtService,
      {
        customer: { findFirst },
        withTenant: async (_tenantId: string, work: () => unknown) => work(),
      } as unknown as PrismaService,
    );
  });

  function executionContext(request: Record<string, unknown>) {
    return {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  }

  it('accepts a customer token and reloads the account in its tenant', async () => {
    verifyAsync.mockResolvedValue({
      sub: 'customer-1',
      tenantId: 'tenant-1',
      type: 'CUSTOMER',
    });
    findFirst.mockResolvedValue({
      id: 'customer-1',
      tenantId: 'tenant-1',
      name: 'Customer',
      phone: '+15555550100',
    });
    const request = {
      headers: { authorization: 'Bearer customer-token' },
    };

    await expect(
      guard.canActivate(executionContext(request)),
    ).resolves.toBe(true);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'customer-1',
          tenantId: 'tenant-1',
        }),
      }),
    );
    expect(request).toHaveProperty('customer.id', 'customer-1');
  });

  it('rejects employee tokens on customer routes', async () => {
    verifyAsync.mockResolvedValue({
      sub: 'employee-1',
      tenantId: 'tenant-1',
      role: 'ADMIN',
    });

    await expect(
      guard.canActivate(
        executionContext({
          headers: { authorization: 'Bearer employee-token' },
        }),
      ),
    ).rejects.toThrow(UnauthorizedException);
    expect(findFirst).not.toHaveBeenCalled();
  });
});
