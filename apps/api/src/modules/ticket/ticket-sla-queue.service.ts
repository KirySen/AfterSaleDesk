import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Prisma,
  TicketStatus,
} from '@prisma/client';
import { Job, Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { PrismaService } from '../../common/database/prisma.service';

const QUEUE_NAME = 'ticket-sla';

interface SlaCheckJob {
  tenantId: string;
  ticketId: string;
  expectedVersion: number;
}

@Injectable()
export class TicketSlaQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TicketSlaQueueService.name);
  private redis: Redis | null = null;
  private queueRedis: Redis | null = null;
  private workerRedis: Redis | null = null;
  private queue: Queue<SlaCheckJob> | null = null;
  private worker: Worker<SlaCheckJob> | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    const redisUrl = this.config.get<string>('REDIS_URL');
    if (!redisUrl || this.config.get('SLA_QUEUE_ENABLED', 'true') === 'false') {
      this.logger.warn(
        'SLA queue is disabled (REDIS_URL missing or SLA_QUEUE_ENABLED=false)',
      );
      return;
    }

    const redis = new Redis(redisUrl, {
      lazyConnect: true,
      connectTimeout: 1500,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });
    redis.on('error', () => {
      this.logger.warn('SLA queue Redis connection error');
    });
    try {
      await redis.connect();
      await redis.ping();
    } catch {
      redis.disconnect();
      this.logger.warn('Redis unavailable; SLA queue is disabled');
      return;
    }

    this.redis = redis;
    this.queueRedis = redis.duplicate({
      maxRetriesPerRequest: null,
      enableOfflineQueue: false,
    });
    this.workerRedis = redis.duplicate({
      maxRetriesPerRequest: null,
      enableOfflineQueue: false,
    });
    this.queueRedis.on('error', () => undefined);
    this.workerRedis.on('error', () => undefined);
    this.queue = new Queue<SlaCheckJob>(QUEUE_NAME, {
      connection: this.queueRedis,
    });
    this.worker = new Worker<SlaCheckJob>(
      QUEUE_NAME,
      async (job: Job<SlaCheckJob>) => this.processDueTicket(job.data),
      {
        connection: this.workerRedis,
        concurrency: 4,
      },
    );
    this.worker.on('failed', (job, error) => {
      this.logger.error(
        `SLA job failed for ticket ${job?.data.ticketId}: ${error.message}`,
      );
    });
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([this.worker?.close(), this.queue?.close()]);
    await Promise.allSettled([
      this.workerRedis?.quit(),
      this.queueRedis?.quit(),
      this.redis?.quit(),
    ]);
    this.workerRedis?.disconnect();
    this.queueRedis?.disconnect();
    this.redis?.disconnect();
    this.worker = null;
    this.queue = null;
    this.workerRedis = null;
    this.queueRedis = null;
    this.redis = null;
  }

  async scheduleTicketCheck(
    tenantId: string,
    ticketId: string,
    slaDueAt: Date,
    expectedVersion: number,
  ): Promise<void> {
    if (!this.queue) return;
    try {
      await this.queue.add(
        'check-ticket-sla',
        { tenantId, ticketId, expectedVersion },
        {
          jobId: `sla-${ticketId}-${expectedVersion}`,
          delay: Math.max(slaDueAt.getTime() - Date.now(), 0),
          removeOnComplete: 1000,
          removeOnFail: 1000,
          attempts: 5,
          backoff: { type: 'exponential', delay: 5000 },
        },
      );
    } catch (error) {
      // Queue failure must not roll back a committed ticket. Dashboard SLA
      // calculations remain the source of truth if delayed processing fails.
      this.logger.error(
        `Could not schedule SLA check for ticket ${ticketId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  async processDueTicket(job: SlaCheckJob): Promise<void> {
    const now = new Date();
    await this.prisma.withTenant(job.tenantId, () =>
      this.prisma.$transaction(async (tx) => {
        const ticket = await tx.ticket.findFirst({
          where: {
            id: job.ticketId,
            tenantId: job.tenantId,
            status: { notIn: [TicketStatus.RESOLVED, TicketStatus.CLOSED] },
            slaDueAt: { lte: now },
            slaAlertedAt: null,
          },
          select: {
            id: true,
            slaDueAt: true,
            status: true,
            slaAlertedAt: true,
          },
        });
        if (!ticket) return;

        const claimed = await tx.ticket.updateMany({
          where: {
            id: ticket.id,
            tenantId: job.tenantId,
            status: { notIn: [TicketStatus.RESOLVED, TicketStatus.CLOSED] },
            slaDueAt: { lte: now },
            slaAlertedAt: null,
          },
          data: { slaAlertedAt: now },
        });
        if (claimed.count !== 1) return;

        await tx.auditLog.create({
          data: {
            tenantId: job.tenantId,
            actorId: 'system:sla-worker',
            actorType: 'SYSTEM',
            actorRole: null,
            action: 'TICKET_SLA_BREACHED',
            entityType: 'TICKET',
            entityId: ticket.id,
            metadata: {
              slaDueAt: ticket.slaDueAt.toISOString(),
              statusAtDetection: ticket.status,
              expectedVersion: job.expectedVersion,
            } satisfies Prisma.InputJsonObject,
          },
        });
      }),
    );
  }
}
