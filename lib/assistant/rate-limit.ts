import { BoardError } from "../board";

const WINDOW_MS = 10 * 60 * 1000;
const MAX_MESSAGES = 30;
const KEY_PREFIX = "express-assistant:rl:";

type MemoryHit = { count: number; resetAt: number };

const memory = new Map<string, MemoryHit>();

function redisEnv(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

async function redisCommand(env: { url: string; token: string }, args: (string | number)[]): Promise<unknown> {
  const response = await fetch(env.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args.map((part) => String(part))),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new BoardError("The shared board database didn't respond. Try again in a moment.", 503);
  }
  const payload = (await response.json()) as { result?: unknown; error?: string };
  if (payload.error) {
    throw new BoardError("The shared board database rejected the update. Try again.", 503);
  }
  return payload.result;
}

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
