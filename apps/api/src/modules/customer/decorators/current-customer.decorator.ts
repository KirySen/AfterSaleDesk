import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { CustomerRequest } from '../customer.types';

export const CurrentCustomer = createParamDecorator(
  (_data: unknown, context: ExecutionContext) => {
    const request = context.switchToHttp().getRequest<CustomerRequest>();
    return request.customer;
  },
);
