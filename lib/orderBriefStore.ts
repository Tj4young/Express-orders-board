import "server-only";

import { randomUUID } from "crypto";
import path from "path";

import { BoardError } from "./board";
import { readJsonFile, redisCommand, redisEnv, withFileLock, writeJsonFile } from "./kvStore";
import { briefCacheKey, briefHasPlaybook, briefMatchesOrder, type OrderBrief } from "./orderBrief";
import type { Order } from "./types";

type BriefFile = {
  briefs: Record<string, OrderBrief>;
};

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function orderBriefFilePath(): string {
  if (process.env.ORDER_BRIEF_FILE) return process.env.ORDER_BRIEF_FILE;
  return path.join(process.cwd(), "data", "order-briefs.json");
}

function parseStored(raw: unknown): OrderBrief | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as OrderBrief;
  if (row.office !== "tempe" && row.office !== "mesa") return null;
  if (typeof row.orderId !== "string" || typeof row.companySummary !== "string") return null;
  if (!Array.isArray(row.idealCandidate)) return null;
  if (!briefHasPlaybook(row)) return null;
  return row;
}

function normalizeFile(raw: unknown): BriefFile {
  if (!raw || typeof raw !== "object") return { briefs: {} };
  const briefs = (raw as { briefs?: unknown }).briefs;
  if (!briefs || typeof briefs !== "object") return { briefs: {} };
  return { briefs: briefs as Record<string, OrderBrief> };
}

function requireStore(): { url: string; token: string } | null {
  const env = redisEnv();
  if (env) return env;
  if (process.env.VERCEL) {
    throw new BoardError(
      "This deployment has no shared database yet. In Vercel, add Upstash Redis, connect it to the project, then redeploy.",
      503,
    );
  }
  return null;
}

export async function readCachedBrief(order: Order): Promise<OrderBrief | null> {
  const key = briefCacheKey(order.office, order.id, order.position, order.client);
  const env = requireStore();
  if (env) {
    const result = await redisCommand(env, ["GET", key]);
    if (typeof result !== "string" || !result) return null;
    try {
      const brief = parseStored(JSON.parse(result));
      return brief && briefMatchesOrder(brief, order) ? brief : null;
    } catch {
      return null;
    }
  }
  const file = await readJsonFile(orderBriefFilePath(), { briefs: {} }, normalizeFile);
  const brief = parseStored(file.briefs[key]);
  return brief && briefMatchesOrder(brief, order) ? brief : null;
}

export async function writeCachedBrief(order: Order, brief: OrderBrief): Promise<void> {
  const key = briefCacheKey(order.office, order.id, order.position, order.client);
  const env = requireStore();
  if (env) {
    await redisCommand(env, ["SET", key, JSON.stringify(brief)]);
    return;
  }
  const filePath = orderBriefFilePath();
  await withFileLock(filePath, "The order brief cache is busy. Try again.", async () => {
    const current = await readJsonFile(filePath, { briefs: {} }, normalizeFile);
    current.briefs[key] = brief;
    await writeJsonFile(filePath, current);
  });
}

async function withLongRedisLock<T>(
  env: { url: string; token: string },
  lockKey: string,
  change: () => Promise<T>,
): Promise<T> {
  const token = randomUUID();
  let acquired = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const result = await redisCommand(env, ["SET", lockKey, token, "NX", "PX", 55000]);
    if (result === "OK") {
      acquired = true;
      break;
    }
    await delay(80 + attempt * 30);
  }
  if (!acquired) throw new BoardError("That order brief is already being written. Try again.", 409);
  try {
    return await change();
  } finally {
    await redisCommand(env, [
      "EVAL",
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      1,
      lockKey,
      token,
    ]).catch(() => undefined);
  }
}

export async function withBriefLock<T>(order: Order, change: () => Promise<T>): Promise<T> {
  const key = `${briefCacheKey(order.office, order.id, order.position, order.client)}:lock`;
  const env = requireStore();
  if (env) return withLongRedisLock(env, key, change);
  return withFileLock(`${orderBriefFilePath()}.${order.id}`, "The order brief cache is busy. Try again.", change);
}
