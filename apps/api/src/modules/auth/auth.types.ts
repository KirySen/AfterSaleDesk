import { UserRole } from '@prisma/client';

export interface AccessTokenPayload {
  sub: string;
  tenantId: string;
  role: UserRole;
}

export interface AuthenticatedUser {
  id: string;
  tenantId: string;
  role: UserRole;
  email: string;
}

export interface AuthenticatedRequest {
  headers: {
    authorization?: string;
  };
  user: AuthenticatedUser;
}
