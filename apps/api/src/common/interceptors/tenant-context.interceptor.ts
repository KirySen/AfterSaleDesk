import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { defer, from, lastValueFrom, Observable } from 'rxjs';
import { PrismaService } from '../database/prisma.service';

interface TenantRequest {
  user?: { tenantId?: string };
  customer?: { tenantId?: string };
}

@Injectable()
export class TenantContextInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<TenantRequest>();
    const tenantId = request.user?.tenantId ?? request.customer?.tenantId;
    if (!tenantId) {
      return next.handle();
    }

    return defer(() =>
      from(
        this.prisma.withTenant(tenantId, () => lastValueFrom(next.handle())),
      ),
    );
  }
}
