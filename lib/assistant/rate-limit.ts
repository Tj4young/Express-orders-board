import { BoardError } from "../board";
import { redisCommand, redisEnv } from "../kvStore";

const WINDOW_MS = 10 * 60 * 1000;
const MAX_MESSAGES = 30;
const KEY_PREFIX = "express-assistant:rl:";

type MemoryHit = { count: number; resetAt: number };

const memory = new Map<string, MemoryHit>();

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

async function hitRedis(ip: string): Promise<number> {
  const env = redisEnv();
  if (!env) return hitMemory(ip);
  const key = `${KEY_PREFIX}${ip}`;
  const count = Number(await redisCommand(env, ["INCR", key]));
  if (count === 1) await redisCommand(env, ["PEXPIRE", key, WINDOW_MS]);
  return count;
}

function hitMemory(ip: string): number {
  const now = Date.now();
  const current = memory.get(ip);
  if (!current || current.resetAt <= now) {
    memory.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return 1;
  }
  current.count += 1;
  return current.count;
}

export async function assertAssistantRateLimit(ip: string): Promise<void> {
  const count = redisEnv() ? await hitRedis(ip) : hitMemory(ip);
  if (count > MAX_MESSAGES) {
    throw new BoardError("The assistant is taking a short break. Try again in a few minutes.", 429);
  }
}

export function resetAssistantRateLimitForTests() {
  memory.clear();
}

export const ASSISTANT_RATE_LIMIT = { max: MAX_MESSAGES, windowMs: WINDOW_MS };
