import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { UserService } from './user.service';

describe('UserService', () => {
  const findMany = jest.fn();
  const service = new UserService({
    user: { findMany },
  } as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('lists only active agents in the administrator tenant', async () => {
    findMany.mockResolvedValue([]);

    await service.listAgents({
      id: 'admin-1',
      tenantId: 'tenant-1',
      role: UserRole.ADMIN,
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: 'tenant-1',
          role: UserRole.AGENT,
          status: 'ACTIVE',
        },
      }),
    );
  });

  it('rejects agents trying to enumerate employees', async () => {
    await expect(
      service.listAgents({
        id: 'agent-1',
        tenantId: 'tenant-1',
        role: UserRole.AGENT,
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
  });
});
