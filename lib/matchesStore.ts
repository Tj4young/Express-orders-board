import "server-only";

import { randomUUID } from "crypto";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "fs/promises";
import path from "path";

import { BoardError } from "./board";
import {
  applyMatchReply,
  createInitialMatchesState,
  isDoNotText,
  markDoNotText,
  matchCounts,
  moveMatchBucket,
  normalizeMatchesState,
  recordMatchSend,
  replaceOrderList,
  type MatchBucket,
  type MatchPushInput,
  type MatchesState,
  type OrderMatchList,
} from "./matches";

const STATE_KEY = "express-order-matches:v1";
const LOCK_KEY = "express-order-matches:lock";

export type MatchesRepository = {
  kind: "redis" | "file";
  read(): Promise<MatchesState>;
  counts(): Promise<Record<string, number>>;
  getList(orderId: string): Promise<OrderMatchList | null>;
  replaceList(input: MatchPushInput, now?: Date): Promise<OrderMatchList>;
  recordSend(orderId: string, phone: string, body: string, now?: Date, senderName?: string): Promise<MatchesState>;
  applyReply(phone: string, text: string, now?: Date): Promise<{ matched: boolean; stop: boolean }>;
  moveBucket(orderId: string, phone: string, bucket: MatchBucket): Promise<OrderMatchList>;
  markDoNotText(phone: string, reason: string, now?: Date): Promise<void>;
  isDoNotText(phone: string): Promise<boolean>;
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

async function mutate<T>(
  read: () => Promise<MatchesState>,
  write: (state: MatchesState) => Promise<void>,
  change: (state: MatchesState) => T,
): Promise<T> {
  const current = await read();
  const result = change(current);
  const next =
    result && typeof result === "object" && "state" in result
      ? (result as { state: MatchesState }).state
      : (result as MatchesState);
  await write(next);
  return result;
}

function createRedisRepository(env: { url: string; token: string }): MatchesRepository {
  const read = async (): Promise<MatchesState> => {
    const result = await redisCommand(env, ["GET", STATE_KEY]);
    if (typeof result !== "string" || !result) return createInitialMatchesState();
    try {
      return normalizeMatchesState(JSON.parse(result));
    } catch {
      return createInitialMatchesState();
    }
  };

  const write = async (state: MatchesState) => {
    await redisCommand(env, ["SET", STATE_KEY, JSON.stringify(state)]);
  };

  const locked = async <T>(change: (state: MatchesState) => T): Promise<T> => {
    const token = randomUUID();
    let acquired = false;
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const result = await redisCommand(env, ["SET", LOCK_KEY, token, "NX", "PX", 4000]);
      if (result === "OK") {
        acquired = true;
        break;
      }
      await delay(40 + attempt * 20);
    }
    if (!acquired) throw new BoardError("Someone else just updated the match lists. Try that again.", 409);
    try {
      return await mutate(read, write, change);
    } finally {
      await redisCommand(env, [
        "EVAL",
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
        1,
        LOCK_KEY,
        token,
      ]).catch(() => undefined);
    }
  };

  return repository("redis", read, locked);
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
  throw new BoardError("The match lists are busy. Try again.", 409);
}

export function createMatchesFileRepository(filePath: string): MatchesRepository {
  const read = async (): Promise<MatchesState> => {
    try {
      const raw = await readFile(filePath, "utf8");
      return normalizeMatchesState(JSON.parse(raw));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return createInitialMatchesState();
      throw error;
    }
  };

  const write = async (state: MatchesState) => {
    await mkdir(path.dirname(filePath), { recursive: true });
    const temporary = `${filePath}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(state), "utf8");
    await rename(temporary, filePath);
  };

  const locked = <T,>(change: (state: MatchesState) => T) => withFileLock(filePath, () => mutate(read, write, change));

  return repository("file", read, locked);
}

function repository(
  kind: MatchesRepository["kind"],
  read: () => Promise<MatchesState>,
  locked: <T>(change: (state: MatchesState) => T) => Promise<T>,
): MatchesRepository {
  return {
    kind,
    read,
    counts: async () => matchCounts(await read()),
    getList: async (orderId) => (await read()).lists[orderId] ?? null,
    replaceList: async (input, now = new Date()) => {
      const result = await locked((state) => replaceOrderList(state, input, now));
      return result.list;
    },
    recordSend: (orderId, phone, body, now = new Date(), senderName = "") =>
      locked((state) => recordMatchSend(state, orderId, phone, body, now, senderName)),
    applyReply: async (phone, text, now = new Date()) => {
      const result = await locked((state) => applyMatchReply(state, phone, text, now));
      return { matched: result.matched, stop: result.stop };
    },
    moveBucket: async (orderId, phone, bucket) => {
      const state = await locked((current) => moveMatchBucket(current, orderId, phone, bucket));
      const list = state.lists[orderId];
      if (!list) throw new BoardError("That order has no match list.", 404);
      return list;
    },
    markDoNotText: async (phone, reason, now = new Date()) => {
      await locked((state) => markDoNotText(state, phone, reason, now));
    },
    isDoNotText: async (phone) => isDoNotText(await read(), phone),
  };
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let singleton: MatchesRepository | null = null;

export function matchesFilePath(): string {
  if (process.env.MATCHES_FILE) return process.env.MATCHES_FILE;
  return path.join(process.cwd(), "data", "matches.json");
}

export function getMatchesRepository(): MatchesRepository {
  if (singleton) return singleton;
  const env = redisEnv();
  if (env) {
    singleton = createRedisRepository(env);
    return singleton;
  }
  if (process.env.VERCEL) {
    throw new BoardError(
      "This deployment has no shared database yet. In Vercel, add Upstash Redis, connect it to the project, then redeploy.",
      503,
    );
  }
  singleton = createMatchesFileRepository(matchesFilePath());
  return singleton;
}

export function resetMatchesRepositoryForTests() {
  singleton = null;
}
