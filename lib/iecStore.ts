import "server-only";

import { randomUUID } from "crypto";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "fs/promises";
import path from "path";

import { BoardError } from "./board";
import { findPriorSubmissions } from "./iecPrior";
import {
  applyInboundReply,
  createCandidate,
  createInitialIecState,
  filterCandidates,
  normalizeIecState,
  parseCandidateInput,
  parseCandidatePatch,
  parseMessagePatch,
  recordMessageSend,
  updateCandidate,
  updateMessageStatus,
  type Clock,
} from "./iec";
import type { IecCandidate, IecListFilters, IecPipelineState } from "./iecTypes";
import { getRepository } from "./store";

const STATE_KEY = "express-iec-pipeline:v1";
const LOCK_KEY = "express-iec-pipeline:lock";

export type IecRepository = {
  kind: "redis" | "file";
  read(): Promise<IecPipelineState>;
  list(filters?: IecListFilters): Promise<IecCandidate[]>;
  create(body: unknown): Promise<{ state: IecPipelineState; candidate: IecCandidate }>;
  update(id: string, body: unknown): Promise<{ state: IecPipelineState; candidate: IecCandidate }>;
  updateMessage(id: string, body: unknown): Promise<{ state: IecPipelineState; candidate: IecCandidate }>;
  recordSend(
    id: string,
    message: import("./iecTypes").IecMessageKey,
    result: {
      status: import("./iecTypes").IecMessageSendStatus;
      whippyMessageId?: string | null;
      error?: string | null;
      automated?: boolean;
    },
  ): Promise<{ state: IecPipelineState; candidate: IecCandidate }>;
  applyReply(
    phone: string,
    text: string,
    intent: "yes" | "no" | "other",
    stage: "interview" | "hire" | null,
  ): Promise<IecCandidate | null>;
  writeState(state: IecPipelineState): Promise<void>;
  markDoNotText(phone: string): Promise<void>;
};

function clock(): Clock {
  return { now: new Date(), id: () => randomUUID() };
}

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

async function recruiters() {
  return (await getRepository().read()).recruiters;
}

async function mutate<T>(
  read: () => Promise<IecPipelineState>,
  write: (state: IecPipelineState) => Promise<void>,
  change: (state: IecPipelineState, now: Clock) => T,
): Promise<T> {
  const current = await read();
  const result = change(current, clock());
  const next =
    result && typeof result === "object" && "state" in result
      ? (result as { state: IecPipelineState }).state
      : (result as IecPipelineState);
  await write(next);
  return result;
}

function createRedisRepository(env: { url: string; token: string }): IecRepository {
  const read = async (): Promise<IecPipelineState> => {
    const result = await redisCommand(env, ["GET", STATE_KEY]);
    if (typeof result !== "string" || !result) return createInitialIecState();
    try {
      return normalizeIecState(JSON.parse(result));
    } catch {
      return createInitialIecState();
    }
  };

  const write = async (state: IecPipelineState) => {
    await redisCommand(env, ["SET", STATE_KEY, JSON.stringify(state)]);
  };

  const locked = async <T>(change: (state: IecPipelineState, now: Clock) => T): Promise<T> => {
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
    if (!acquired) throw new BoardError("Someone else just updated the IEC list. Try that again.", 409);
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
  throw new BoardError("The IEC list is busy. Try again.", 409);
}

export function createIecFileRepository(filePath: string): IecRepository {
  const read = async (): Promise<IecPipelineState> => {
    try {
      const raw = await readFile(filePath, "utf8");
      return normalizeIecState(JSON.parse(raw));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return createInitialIecState();
      throw error;
    }
  };

  const write = async (state: IecPipelineState) => {
    await mkdir(path.dirname(filePath), { recursive: true });
    const temporary = `${filePath}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(state), "utf8");
    await rename(temporary, filePath);
  };

  const locked = <T,>(change: (state: IecPipelineState, now: Clock) => T) =>
    withFileLock(filePath, () => mutate(read, write, change));

  return repository("file", read, locked);
}

function repository(
  kind: IecRepository["kind"],
  read: () => Promise<IecPipelineState>,
  locked: <T>(change: (state: IecPipelineState, now: Clock) => T) => Promise<T>,
): IecRepository {
  return {
    kind,
    read,
    list: async (filters = {}) => filterCandidates((await read()).candidates, filters),
    create: async (body) => {
      const people = await recruiters();
      return locked((state, now) => {
        const input = parseCandidateInput(body, people);
        const created = createCandidate(state, input, now);
        const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
        let candidate = created.candidate;
        let nextState = created.state;
        if (raw.doNotAutoText === true || raw.source === "pipeline" || raw.source === "import") {
          candidate = {
            ...candidate,
            doNotAutoText: raw.doNotAutoText === true ? true : candidate.doNotAutoText,
            source: raw.source === "pipeline" || raw.source === "import" ? raw.source : candidate.source,
          };
          nextState = {
            ...nextState,
            candidates: nextState.candidates.map((item) => (item.id === candidate.id ? candidate : item)),
          };
        }
        const prior = findPriorSubmissions(state.candidates, input);
        if (prior && raw.acknowledgePriorSubmit !== true) {
          throw new BoardError(`${prior.message}. Check Submit anyway to continue.`, 409);
        }
        if (!prior) return { candidate, state: nextState };
        candidate = {
          ...candidate,
          priorSubmitAcknowledgedAt: now.now.toISOString(),
          priorSubmitSummary: prior.message,
          activity: [
            ...candidate.activity,
            { id: now.id(), at: now.now.toISOString(), summary: `Acknowledged prior IEC submission. ${prior.message}` },
          ],
        };
        return {
          candidate,
          state: {
            ...nextState,
            candidates: nextState.candidates.map((item) => (item.id === candidate.id ? candidate : item)),
          },
        };
      });
    },
    update: async (id, body) => {
      const people = await recruiters();
      return locked((state, now) => {
        const current = state.candidates.find((item) => item.id === id);
        if (!current) throw new BoardError("That candidate is not on the IEC list.", 404);
        const roster = people.some((person) => person.id === current.recruiterId)
          ? people
          : [...people, { id: current.recruiterId, name: "Former recruiter", office: current.office }];
        return updateCandidate(state, id, parseCandidatePatch(body, roster, current), now);
      });
    },
    updateMessage: (id, body) =>
      locked((state, now) => updateMessageStatus(state, id, parseMessagePatch(body), now)),
    recordSend: (id, message, result) => locked((state, now) => recordMessageSend(state, id, message, result, now)),
    applyReply: async (phone, text, intent, stage) => {
      const result = await locked((state, now) => applyInboundReply(state, phone, text, intent, stage, now));
      return result.candidate;
    },
    writeState: async (state) => {
      await locked(() => state);
    },
    markDoNotText: async (phone) => {
      await locked((state, now) => {
        const digits = phone.replace(/\D/g, "").slice(-10);
        return {
          ...state,
          updatedAt: now.now.toISOString(),
          candidates: state.candidates.map((candidate) =>
            candidate.phone.replace(/\D/g, "").slice(-10) === digits
              ? { ...candidate, doNotText: true, updatedAt: now.now.toISOString() }
              : candidate,
          ),
        };
      });
    },
  };
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let singleton: IecRepository | null = null;

export function iecFilePath(): string {
  if (process.env.IEC_FILE) return process.env.IEC_FILE;
  return path.join(process.cwd(), "data", "iec.json");
}

export function getIecRepository(): IecRepository {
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
  singleton = createIecFileRepository(iecFilePath());
  return singleton;
}

/** Test helper so a file repository isn't reused across cases. */
export function resetIecRepositoryForTests() {
  singleton = null;
}
