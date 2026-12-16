import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  RateLimiterMemory,
  RateLimiterRedis,
} from 'rate-limiter-flexible';
import Redis from 'ioredis';
import { createHash } from 'node:crypto';

const POINTS = 5;
const DURATION_SECONDS = 15 * 60;

function isRateLimited(error: unknown): error is { msBeforeNext: number } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'msBeforeNext' in error &&
    typeof error.msBeforeNext === 'number'
  );
}

@Injectable()
export class LoginRateLimitService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LoginRateLimitService.name);
  private readonly memoryLimiter = new RateLimiterMemory({
    points: POINTS,
    duration: DURATION_SECONDS,
  });
  private redis: Redis | null = null;
  private redisLimiter: RateLimiterRedis | null = null;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    const redisUrl = this.config.get<string>('REDIS_URL');
    if (!redisUrl) return;

    const redis = new Redis(redisUrl, {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      retryStrategy: () => null,
    });
    redis.on('error', () => {
      this.logger.warn('Redis connection error; login limits will use memory');
    });
    try {
      await redis.connect();
      this.redis = redis;
      this.redisLimiter = new RateLimiterRedis({
        storeClient: redis,
        keyPrefix: 'aftersale:login:limit',
        points: POINTS,
        duration: DURATION_SECONDS,
      });
      this.logger.log('Redis-backed login rate limiting enabled');
    } catch {
      redis.disconnect();
      this.logger.warn('Redis is unavailable; using process-local login limits');
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => this.redis?.disconnect());
    }
  }

  async consume(scope: 'employee' | 'customer', identity: string): Promise<void> {
    const key = this.key(scope, identity);
    if (this.redisLimiter) {
      try {
        await this.redisLimiter.consume(key);
        return;
      } catch (error) {
        if (isRateLimited(error)) throw this.tooManyRequests();
        this.logger.warn('Redis rate limiter failed; falling back to memory');
        this.redisLimiter = null;
        this.redis?.disconnect();
        this.redis = null;
      }
    }

    try {
      await this.memoryLimiter.consume(key);
    } catch (error) {
      if (isRateLimited(error)) throw this.tooManyRequests();
      throw error;
    }
  }

  async reset(scope: 'employee' | 'customer', identity: string): Promise<void> {
    const key = this.key(scope, identity);
    await this.memoryLimiter.delete(key);
    if (this.redisLimiter) {
      await this.redisLimiter.delete(key).catch(() => undefined);
    }
  }

  private key(scope: string, identity: string) {
    const digest = createHash('sha256').update(identity).digest('hex');
    return `${scope}:${digest}`;
  }

  private tooManyRequests() {
    return new HttpException(
      {
        code: 'TOO_MANY_LOGIN_ATTEMPTS',
        message: 'Too many login attempts. Please try again later.',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
