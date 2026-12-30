import "server-only";

import { randomUUID } from "crypto";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "fs/promises";
import path from "path";

import { BoardError } from "./board";

export function redisEnv(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

export async function redisCommand(env: { url: string; token: string }, args: (string | number)[]): Promise<unknown> {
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

export async function withFileLock<T>(filePath: string, busyMessage: string, change: () => Promise<T>): Promise<T> {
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
  throw new BoardError(busyMessage, 409);
}

export async function withRedisLock<T>(
  env: { url: string; token: string },
  lockKey: string,
  busyMessage: string,
  change: () => Promise<T>,
): Promise<T> {
  const token = randomUUID();
  let acquired = false;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const result = await redisCommand(env, ["SET", lockKey, token, "NX", "PX", 4000]);
    if (result === "OK") {
      acquired = true;
      break;
    }
    await delay(40 + attempt * 20);
  }
  if (!acquired) throw new BoardError(busyMessage, 409);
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

export async function readJsonFile<T>(filePath: string, fallback: T, normalize: (raw: unknown) => T): Promise<T> {
  try {
    const raw = await readFile(filePath, "utf8");
    return normalize(JSON.parse(raw));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return fallback;
    throw error;
  }
}

export async function writeJsonFile(filePath: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(value), "utf8");
  await rename(temporary, filePath);
}
