import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RedisService } from '../redis/redis.service';

export const MAX_ACTIVE_AI_REQUESTS = 2;
/** A request left behind by a crashed server stops counting after this long. */
const STALE_MS = 15 * 60_000;

/** Counted in Redis so the limit holds across API instances. */
@Injectable()
export class AiRequestLimiter {
  constructor(private readonly redis: RedisService) {}

  async run<T>(userId: string, work: () => Promise<T>): Promise<T> {
    const key = `ai:active:${userId}`;
    const id = randomUUID();
    const now = Date.now();
    const replies = await this.redis.client
      .multi()
      .zremrangebyscore(key, 0, now - STALE_MS)
      .zadd(key, now, id)
      .zcard(key)
      .pexpire(key, STALE_MS)
      .exec();
    try {
      if (Number(replies?.[2]?.[1]) > MAX_ACTIVE_AI_REQUESTS)
        throw new HttpException(
          'Your other AI requests are still running. Wait for one to finish, then retry.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      return await work();
    } finally {
      await this.redis.client.zrem(key, id);
    }
  }
}
