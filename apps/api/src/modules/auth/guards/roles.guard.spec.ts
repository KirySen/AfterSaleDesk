import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  const getAllAndOverride = jest.fn();
  let guard: RolesGuard;

  beforeEach(() => {
    jest.clearAllMocks();
    guard = new RolesGuard({ getAllAndOverride } as unknown as Reflector);
  });

  function executionContext(user?: { role: UserRole }) {
    return {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as unknown as ExecutionContext;
  }

  it('allows the required role', () => {
    getAllAndOverride.mockReturnValue([UserRole.ADMIN]);
    expect(
      guard.canActivate(executionContext({ role: UserRole.ADMIN })),
    ).toBe(true);
  });

  it('rejects an authenticated employee with an insufficient role', () => {
    getAllAndOverride.mockReturnValue([UserRole.ADMIN]);
    expect(() =>
      guard.canActivate(executionContext({ role: UserRole.AGENT })),
    ).toThrow(ForbiddenException);
  });

  it('allows a route with no role restriction', () => {
    getAllAndOverride.mockReturnValue(undefined);
    expect(guard.canActivate(executionContext())).toBe(true);
  });
});
