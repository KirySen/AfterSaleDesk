import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErpConnection, ErpProvider, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import {
  decryptSecret,
  encryptSecret,
} from '../../common/security/secret-box';
import { AuthenticatedUser } from '../auth/auth.types';
import { OrderSyncService } from '../order/order-sync.service';
import { fetchErpOrders } from './domain/erp-connector';
import { CreateErpConnectionDto } from './dto/create-erp-connection.dto';
import { ListErpSyncRunsDto } from './dto/list-erp-sync-runs.dto';
import { UpdateErpConnectionDto } from './dto/update-erp-connection.dto';

const RUNNING_TIMEOUT_MS = 10 * 60_000;

@Injectable()
export class ErpService {
  private readonly activeSyncs = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly orderSync: OrderSyncService,
  ) {}

  async listConnections(actor: AuthenticatedUser) {
    const connections = await this.prisma.erpConnection.findMany({
      where: { tenantId: actor.tenantId },
      orderBy: { createdAt: 'asc' },
    });
    return connections.map((connection) => this.toPublicConnection(connection));
  }

  async createConnection(
    actor: AuthenticatedUser,
    input: CreateErpConnectionDto,
  ) {
    this.assertProviderConfig(input.provider, input.baseUrl);
    const existingCount = await this.prisma.erpConnection.count({
      where: { tenantId: actor.tenantId },
    });
    if (existingCount > 0) {
      throw new ConflictException(
        'First version supports only one ERP connection per tenant; update or delete the existing connection',
      );
    }
    let connection: ErpConnection;
    try {
      connection = await this.prisma.erpConnection.create({
        data: {
          tenantId: actor.tenantId,
          name: input.name.trim(),
          provider: input.provider,
          baseUrl: input.baseUrl?.trim() || null,
          credentialCipher: input.apiKey
            ? encryptSecret(input.apiKey, this.secretKey())
            : null,
          config: (input.config ?? undefined) as Prisma.InputJsonValue | undefined,
          enabled: input.enabled ?? true,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('An ERP connection with this name exists');
      }
      throw error;
    }
    await this.writeAudit(actor, 'ERP_CONNECTION_CREATED', connection.id, {
      provider: connection.provider,
      name: connection.name,
    });
    return this.toPublicConnection(connection);
  }

  async updateConnection(
    actor: AuthenticatedUser,
    connectionId: string,
    input: UpdateErpConnectionDto,
  ) {
    const existing = await this.prisma.erpConnection.findFirst({
      where: { id: connectionId, tenantId: actor.tenantId },
    });
    if (!existing) {
      throw new NotFoundException('ERP connection not found');
    }
    const nextProvider = input.provider ?? existing.provider;
    const nextBaseUrl =
      input.baseUrl === undefined ? existing.baseUrl : input.baseUrl.trim() || null;
    this.assertProviderConfig(nextProvider, nextBaseUrl);

    let credentialCipher = existing.credentialCipher;
    if (input.apiKey !== undefined) {
      credentialCipher = input.apiKey
        ? encryptSecret(input.apiKey, this.secretKey())
        : null;
    }

    let connection: ErpConnection;
    try {
      connection = await this.prisma.erpConnection.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.provider !== undefined ? { provider: input.provider } : {}),
          ...(input.baseUrl !== undefined ? { baseUrl: nextBaseUrl } : {}),
          ...(input.config !== undefined
            ? { config: input.config as Prisma.InputJsonValue }
            : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          credentialCipher,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('An ERP connection with this name exists');
      }
      throw error;
    }
    await this.writeAudit(actor, 'ERP_CONNECTION_UPDATED', connection.id, {
      provider: connection.provider,
      enabled: connection.enabled,
      credentialChanged: input.apiKey !== undefined,
    });
    return this.toPublicConnection(connection);
  }

  async deleteConnection(actor: AuthenticatedUser, connectionId: string) {
    const existing = await this.prisma.erpConnection.findFirst({
      where: { id: connectionId, tenantId: actor.tenantId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('ERP connection not found');
    }
    await this.prisma.erpConnection.delete({ where: { id: existing.id } });
    await this.writeAudit(actor, 'ERP_CONNECTION_DELETED', existing.id, {
      note: 'Synced orders are retained',
    });
    return { success: true };
  }

  async syncConnection(actor: AuthenticatedUser, connectionId: string) {
    const connection = await this.prisma.erpConnection.findFirst({
      where: { id: connectionId, tenantId: actor.tenantId },
    });
    if (!connection) {
      throw new NotFoundException('ERP connection not found');
    }
    if (!connection.enabled) {
      throw new BadRequestException('ERP connection is disabled');
    }
    const lockKey = `${actor.tenantId}:${connection.id}`;
    if (this.activeSyncs.has(lockKey)) {
      throw new ConflictException('A sync run is already in progress');
    }
    this.activeSyncs.add(lockKey);
    try {
      const now = new Date();
      await this.prisma.erpSyncRun.updateMany({
        where: {
          tenantId: actor.tenantId,
          connectionId: connection.id,
          status: 'RUNNING',
          startedAt: { lt: new Date(now.getTime() - RUNNING_TIMEOUT_MS) },
        },
        data: {
          status: 'FAILED',
          finishedAt: now,
          errorSummary: 'Sync timed out before completion',
        },
      });
      const running = await this.prisma.erpSyncRun.findFirst({
        where: {
          tenantId: actor.tenantId,
          connectionId: connection.id,
          status: 'RUNNING',
        },
        select: { id: true },
      });
      if (running) {
        throw new ConflictException('A sync run is already in progress');
      }

      const startedAt = new Date();
      const run = await this.prisma.erpSyncRun.create({
        data: {
          tenantId: actor.tenantId,
          connectionId: connection.id,
          trigger: 'MANUAL',
          status: 'RUNNING',
          triggeredById: actor.id,
          startedAt,
        },
      });

      let fetchedCount = 0;
      let createdCount = 0;
      let updatedCount = 0;
      let failedCount = 0;
      const errors: string[] = [];
      let status = 'SUCCEEDED';

      try {
        const credential = connection.credentialCipher
          ? decryptSecret(connection.credentialCipher, this.secretKey())
          : null;
        const result = await fetchErpOrders({
          provider: connection.provider,
          baseUrl: connection.baseUrl,
          credential,
          config: (connection.config ?? null) as Record<string, unknown> | null,
          updatedSince: connection.lastSyncAt,
        });
        fetchedCount = result.orders.length;
        const customerIndex = await this.orderSync.buildCustomerIndex(
          actor.tenantId,
        );
        for (const order of result.orders) {
          try {
            const outcome = await this.orderSync.upsertFromErp(
              actor.tenantId,
              connection.provider,
              order,
              customerIndex,
            );
            if (outcome === 'created') createdCount += 1;
            else updatedCount += 1;
          } catch (error) {
            failedCount += 1;
            if (errors.length < 5) {
              errors.push(
                `${order.externalId}: ${error instanceof Error ? error.message : 'sync failed'}`,
              );
            }
          }
        }
        if (failedCount > 0) {
          status = createdCount + updatedCount > 0 ? 'PARTIAL' : 'FAILED';
        }
      } catch (error) {
        status = 'FAILED';
        errors.push(
          error instanceof Error ? error.message : 'ERP fetch failed',
        );
      }

      const finishedAt = new Date();
      const errorSummary = errors.length ? errors.join('; ').slice(0, 2000) : null;
      const [finishedRun] = await Promise.all([
        this.prisma.erpSyncRun.update({
          where: { id: run.id },
          data: {
            status,
            fetchedCount,
            createdCount,
            updatedCount,
            failedCount,
            errorSummary,
            finishedAt,
          },
        }),
        this.prisma.erpConnection.update({
          where: { id: connection.id },
          data: {
            lastSyncAt: status === 'FAILED' && fetchedCount === 0
              ? connection.lastSyncAt
              : startedAt,
            lastSyncStatus: status,
            lastSyncError: errorSummary,
          },
        }),
        this.writeAudit(actor, 'ERP_SYNC_COMPLETED', connection.id, {
          runId: run.id,
          status,
          fetchedCount,
          createdCount,
          updatedCount,
          failedCount,
        }),
      ]);
      return finishedRun;
    } finally {
      this.activeSyncs.delete(lockKey);
    }
  }

  async listSyncRuns(actor: AuthenticatedUser, filters: ListErpSyncRunsDto) {
    const where: Prisma.ErpSyncRunWhereInput = {
      tenantId: actor.tenantId,
      ...(filters.connectionId ? { connectionId: filters.connectionId } : {}),
    };
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 20;
    const [items, total] = await Promise.all([
      this.prisma.erpSyncRun.findMany({
        where,
        orderBy: { startedAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.erpSyncRun.count({ where }),
    ]);
    return {
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  private assertProviderConfig(
    provider: ErpProvider,
    baseUrl: string | null | undefined,
  ) {
    if (provider === ErpProvider.HTTP && !baseUrl?.trim()) {
      throw new BadRequestException('HTTP ERP connection requires baseUrl');
    }
  }

  private secretKey(): string {
    const configured = this.config.get<string>('ERP_CREDENTIAL_KEY');
    if (configured && configured.length >= 16) return configured;
    const fallback = this.config.get<string>('JWT_ACCESS_SECRET');
    if (!fallback) {
      throw new Error('ERP credential encryption key is not configured');
    }
    return fallback;
  }

  private toPublicConnection(connection: ErpConnection) {
    const { credentialCipher, ...rest } = connection;
    return { ...rest, hasCredential: Boolean(credentialCipher) };
  }

  private async writeAudit(
    actor: AuthenticatedUser,
    action: string,
    entityId: string,
    metadata: Prisma.InputJsonObject,
  ) {
    await this.prisma.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorId: actor.id,
        actorType: 'USER',
        actorRole: actor.role,
        action,
        entityType: 'ERP_CONNECTION',
        entityId,
        metadata,
      },
    });
  }
}
