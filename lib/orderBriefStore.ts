import "server-only";

import { randomUUID } from "crypto";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "fs/promises";
import path from "path";

import { BoardError } from "./board";
import { briefCacheKey, briefMatchesOrder, type OrderBrief } from "./orderBrief";
import type { Order } from "./types";

type BriefFile = {
  briefs: Record<string, OrderBrief>;
};

function redisEnv(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

async function redisCommand(env: { url: string; token: string }, args: (string | number)[]): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(env.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args.map((part) => String(part))),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new BoardError("The shared board database didn't respond. Try again in a moment.", 503);
  }
  if (!response.ok) {
    throw new BoardError("The shared board database didn't respond. Try again in a moment.", 503);
  }
  const payload = (await response.json()) as { result?: unknown; error?: string };
  if (payload.error) {
    throw new BoardError("The shared board database rejected the update. Try again.", 503);
  }
  return payload.result;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function orderBriefFilePath(): string {
  if (process.env.ORDER_BRIEF_FILE) return process.env.ORDER_BRIEF_FILE;
  return path.join(process.cwd(), "data", "order-briefs.json");
}

async function readFileStore(filePath: string): Promise<BriefFile> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as BriefFile;
    if (!parsed || typeof parsed !== "object" || !parsed.briefs || typeof parsed.briefs !== "object") {
      return { briefs: {} };
    }
    return { briefs: parsed.briefs };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { briefs: {} };
    throw error;
  }
}

async function writeFileStore(filePath: string, state: BriefFile) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(state), "utf8");
  await rename(temporary, filePath);
}

async function withFileLock<T>(filePath: string, change: () => Promise<T>): Promise<T> {
  const lockPath = `${filePath}.lock`;
  await mkdir(path.dirname(filePath), { recursive: true });
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const handle = await open(lockPath, "wx");
      await handle.close();
      try {
        return await change();
      } finally {
        await rm(lockPath, { force: true });
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") throw error;
      const info = await stat(lockPath).catch(() => null);
      if (info && Date.now() - info.mtimeMs > 8000) {
        await rm(lockPath, { force: true });
        continue;
      }
      await delay(25 + attempt * 15);
    }
  }
  throw new BoardError("The order brief cache is busy. Try again.", 409);
}

function parseStored(raw: unknown): OrderBrief | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as OrderBrief;
  if (row.office !== "tempe" && row.office !== "mesa") return null;
  if (typeof row.orderId !== "string" || typeof row.companySummary !== "string") return null;
  if (!Array.isArray(row.idealCandidate)) return null;
  return row;
}

export async function readCachedBrief(order: Order): Promise<OrderBrief | null> {
  const key = briefCacheKey(order.office, order.id, order.position, order.client);
  const env = redisEnv();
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
  if (process.env.VERCEL) {
    throw new BoardError(
      "This deployment has no shared database yet. In Vercel, add Upstash Redis, connect it to the project, then redeploy.",
      503,
    );
  }
  const file = await readFileStore(orderBriefFilePath());
  const brief = parseStored(file.briefs[key]);
  return brief && briefMatchesOrder(brief, order) ? brief : null;
}

export async function writeCachedBrief(order: Order, brief: OrderBrief): Promise<void> {
  const key = briefCacheKey(order.office, order.id, order.position, order.client);
  const env = redisEnv();
  if (env) {
    await redisCommand(env, ["SET", key, JSON.stringify(brief)]);
    return;
  }
  if (process.env.VERCEL) {
    throw new BoardError(
      "This deployment has no shared database yet. In Vercel, add Upstash Redis, connect it to the project, then redeploy.",
      503,
    );
  }
  const filePath = orderBriefFilePath();
  await withFileLock(filePath, async () => {
    const current = await readFileStore(filePath);
    current.briefs[key] = brief;
    await writeFileStore(filePath, current);
  });
}

export async function withBriefLock<T>(order: Order, change: () => Promise<T>): Promise<T> {
  const key = `${briefCacheKey(order.office, order.id, order.position, order.client)}:lock`;
  const env = redisEnv();
  if (env) {
    const token = randomUUID();
    let acquired = false;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const result = await redisCommand(env, ["SET", key, token, "NX", "PX", 50000]);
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
        key,
        token,
      ]).catch(() => undefined);
    }
  }
  return withFileLock(`${orderBriefFilePath()}.${order.id}`, change);
}
