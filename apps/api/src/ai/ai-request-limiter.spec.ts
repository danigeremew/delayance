import { describe, expect, it } from 'vitest';
import type { RedisService } from '../redis/redis.service';
import { AiRequestLimiter } from './ai-request-limiter';
import { answerStream } from './answer-stream';

/** A sorted set in memory, covering only what the limiter calls. */
function redis() {
  const sets = new Map<string, Map<string, number>>();
  const of = (key: string) => sets.get(key) ?? sets.set(key, new Map()).get(key)!;
  const multi = () => {
    const replies: [null, unknown][] = [];
    const chain = {
      zremrangebyscore(key: string, min: number, max: number) {
        for (const [id, score] of of(key)) if (score >= min && score <= max) of(key).delete(id);
        replies.push([null, 0]);
        return chain;
      },
      zadd(key: string, score: number, id: string) {
        of(key).set(id, score);
        replies.push([null, 1]);
        return chain;
      },
      zcard(key: string) {
        replies.push([null, of(key).size]);
        return chain;
      },
      pexpire() {
        replies.push([null, 1]);
        return chain;
      },
      exec: async () => replies,
    };
    return chain;
  };
  const zrem = async (key: string, id: string) => of(key).delete(id);
  return { client: { multi, zrem } } as unknown as RedisService;
}

describe('AI request limit', () => {
  it('refuses a third request per user and frees the slot when one ends', async () => {
    const limiter = new AiRequestLimiter(redis());
    let finish!: () => void;
    const held = new Promise<void>((resolve) => (finish = resolve));
    const running = [limiter.run('a', () => held), limiter.run('a', () => held)];
    await expect(limiter.run('a', async () => 'third')).rejects.toMatchObject({ status: 429 });
    await expect(limiter.run('b', async () => 'other user')).resolves.toBe('other user');
    finish();
    await Promise.all(running);
    await expect(limiter.run('a', async () => 'later')).resolves.toBe('later');
  });
});

describe('answer streaming', () => {
  it('decodes escapes split anywhere and stops at the end of the answer', () => {
    const reply = JSON.stringify({ answer: 'Say "hi"\n\u0007 ሰላም \\ done', text: 'not shown' });
    for (let size = 1; size <= 7; size++) {
      let seen = '';
      const feed = answerStream((delta) => (seen += delta));
      for (let at = 0; at < reply.length; at += size) feed(reply.slice(at, at + size));
      expect(seen).toBe('Say "hi"\n\u0007 ሰላም \\ done');
    }
  });
});
