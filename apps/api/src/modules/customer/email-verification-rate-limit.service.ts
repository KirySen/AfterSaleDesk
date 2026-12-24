import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { createHash } from 'node:crypto';

type Scope = 'email-code:tenant-email' | 'email-code:ip' | 'register:ip';

interface LimiterPolicy {
  points: number;
  durationSeconds: number;
  code: string;
  message: string;
}

const POLICIES: Record<Scope, LimiterPolicy> = {
  'email-code:tenant-email': {
    points: 5,
    durationSeconds: 15 * 60,
    code: 'TOO_MANY_EMAIL_CODE_REQUESTS',
    message: '验证码发送次数过多，请稍后再试',
  },
  'email-code:ip': {
    points: 60,
    durationSeconds: 15 * 60,
    code: 'TOO_MANY_EMAIL_CODE_REQUESTS',
    message: '验证码发送次数过多，请稍后再试',
  },
  'register:ip': {
    points: 120,
    durationSeconds: 15 * 60,
    code: 'TOO_MANY_EMAIL_VERIFICATION_ATTEMPTS',
    message: '验证尝试次数过多，请稍后再试',
  },
};

function isRateLimited(error: unknown): error is { msBeforeNext: number } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'msBeforeNext' in error &&
    typeof error.msBeforeNext === 'number'
  );
}

@Injectable()
export class EmailVerificationRateLimitService {
  private readonly limiters = new Map<Scope, RateLimiterMemory>();

  constructor() {
    for (const [scope, policy] of Object.entries(POLICIES) as [
      Scope,
      LimiterPolicy,
    ][]) {
      this.limiters.set(
        scope,
        new RateLimiterMemory({
          points: policy.points,
          duration: policy.durationSeconds,
        }),
      );
    }
  }

  async consume(scope: Scope, identity: string): Promise<void> {
    const key = createHash('sha256').update(identity).digest('hex');
    const limiter = this.limiters.get(scope);
    if (!limiter) return;
    try {
      await limiter.consume(key);
    } catch (error) {
      if (isRateLimited(error)) {
        const policy = POLICIES[scope];
        throw new HttpException(
          { code: policy.code, message: policy.message },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw error;
    }
  }

  async reset(scope: Scope, identity: string): Promise<void> {
    const key = createHash('sha256').update(identity).digest('hex');
    await this.limiters.get(scope)?.delete(key);
  }
}
