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

export const PLAN_LIMIT_CODE = "plan_limit";
export const PLAN_LIMIT_MESSAGE = "The shared board database has reached its current plan limit.";
export const RECORD_CACHE_MS = 45_000;

export function isPlanLimitError(status: number, errorText: string): boolean {
  const text = errorText.toLowerCase();
  return text.includes("fixed plan limits") || text.includes("plan limit") || (status === 403 && text.includes("limit"));
}

function redisErrorText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const payload = JSON.parse(trimmed) as { error?: unknown };
    if (typeof payload.error === "string" && payload.error.trim()) return payload.error.trim();
  } catch {
    /* Use the raw body when Upstash did not return JSON. */
  }
  return trimmed.slice(0, 500);
}

function logRedisFailure(command: string, status: number | null, errorText: string) {
  console.error("Upstash Redis command failed", {
    command,
    status,
    error: errorText.slice(0, 500),
  });
}

function throwRedisFailure(status: number, errorText: string): never {
  if (isPlanLimitError(status, errorText)) {
    throw new BoardError(PLAN_LIMIT_MESSAGE, 503, PLAN_LIMIT_CODE);
  }
  throw new BoardError("The shared board database didn't respond. Try again in a moment.", 503);
}

export async function redisCommand(env: { url: string; token: string }, args: (string | number)[]): Promise<unknown> {
  const command = String(args[0] ?? "");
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
  } catch (error) {
    const message = error instanceof Error ? error.message : "network error";
    logRedisFailure(command, null, message);
    throw new BoardError("The shared board database didn't respond. Try again in a moment.", 503);
  }
  const raw = await response.text();
  if (!response.ok) {
    const errorText = redisErrorText(raw);
    logRedisFailure(command, response.status, errorText);
    throwRedisFailure(response.status, errorText);
  }
  let payload: { result?: unknown; error?: string };
  try {
    payload = JSON.parse(raw) as { result?: unknown; error?: string };
  } catch {
    logRedisFailure(command, response.status, raw.slice(0, 500));
    throw new BoardError("The shared board database didn't respond. Try again in a moment.", 503);
  }
  if (payload.error) {
    logRedisFailure(command, response.status, payload.error);
    if (isPlanLimitError(response.status, payload.error)) {
      throw new BoardError(PLAN_LIMIT_MESSAGE, 503, PLAN_LIMIT_CODE);
    }
    throw new BoardError("The shared board database rejected the update. Try again.", 503);
  }
  return payload.result;
}

export async function bumpRedisVersion(env: { url: string; token: string }, key: string): Promise<string> {
  const result = await redisCommand(env, ["INCR", key]);
  return String(result ?? "1");
}

export async function readRedisVersion(env: { url: string; token: string }, key: string): Promise<string> {
  const result = await redisCommand(env, ["GET", key]);
  if (typeof result === "number") return String(result);
  if (typeof result === "string" && result) return result;
  return "0";
}

export async function readRedisVersions(env: { url: string; token: string }, keys: string[]): Promise<string[]> {
  if (keys.length === 0) return [];
  const result = await redisCommand(env, ["MGET", ...keys]);
  if (!Array.isArray(result)) return keys.map(() => "0");
  return result.map((value) => {
    if (typeof value === "number") return String(value);
    if (typeof value === "string" && value) return value;
    return "0";
  });
}

export async function bumpFileVersion(filePath: string): Promise<void> {
  const verPath = `${filePath}.ver`;
  let current = 0;
  try {
    current = Number(await readFile(verPath, "utf8")) || 0;
  } catch {
    current = 0;
  }
  await mkdir(path.dirname(verPath), { recursive: true });
  await writeFile(verPath, String(current + 1), "utf8");
}

export async function readFileVersion(filePath: string): Promise<string> {
  try {
    const raw = (await readFile(`${filePath}.ver`, "utf8")).trim();
    return raw || "0";
  } catch {
    return "0";
  }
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
