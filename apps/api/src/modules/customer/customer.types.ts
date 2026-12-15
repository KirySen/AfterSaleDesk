export interface CustomerTokenPayload {
  sub: string;
  tenantId: string;
  type: 'CUSTOMER';
}

export interface AuthenticatedCustomer {
  id: string;
  tenantId: string;
  name: string;
  phone: string;
}

export interface CustomerRequest {
  headers: {
    authorization?: string;
  };
  customer: AuthenticatedCustomer;
}
