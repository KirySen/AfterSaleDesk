import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { AsyncLocalStorage } from 'node:async_hooks';

interface TenantDatabaseContext {
  prisma: Prisma.TransactionClient;
  tenantId: string;
}

const tenantContext = new AsyncLocalStorage<TenantDatabaseContext>();
const RLS_ROLE = 'aftersale_rls_app';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super();
    return new Proxy(this, {
      get(target, property, receiver) {
        const store = tenantContext.getStore();
        const value = Reflect.get(target, property, receiver);
        if (store && typeof property === 'string') {
          if (property === '$transaction') {
            return (
              argument:
                | Prisma.PrismaPromise<unknown>[]
                | ((client: Prisma.TransactionClient) => unknown),
              ...options: unknown[]
            ) => {
              if (typeof argument === 'function') {
                return argument(store.prisma);
              }
              return (value as (...args: unknown[]) => unknown).apply(
                target,
                [argument, ...options],
              );
            };
          }
          if (
            property.startsWith('$') &&
            ![
              '$queryRaw',
              '$queryRawUnsafe',
              '$executeRaw',
              '$executeRawUnsafe',
            ].includes(property)
          ) {
            return typeof value === 'function' ? value.bind(target) : value;
          }
          const txValue = Reflect.get(store.prisma, property, store.prisma);
          if (txValue !== undefined) {
            return property.startsWith('$') && typeof txValue === 'function'
              ? txValue.bind(store.prisma)
              : txValue;
          }
        }
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Runs work in a transaction bound to one tenant. The transaction switches
   * to the non-owner RLS role so row-level policies are enforced even when the
   * API's migration connection belongs to a table owner.
   */
  async withTenant<T>(
    tenantId: string,
    work: () => Promise<T> | T,
  ): Promise<T> {
    if (tenantContext.getStore()) {
      return work();
    }
    const result = await PrismaClient.prototype.$transaction.call(
      this,
      async (tx: Prisma.TransactionClient) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        await tx.$executeRawUnsafe(`SET LOCAL ROLE ${RLS_ROLE}`);
        return tenantContext.run(
          { prisma: tx, tenantId },
          async () => work(),
        );
      },
    );
    return result as T;
  }
}
