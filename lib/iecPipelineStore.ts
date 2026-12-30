import "server-only";

import { randomUUID } from "crypto";
import path from "path";

import { BoardError } from "./board";
import type { Clock } from "./iec";
import {
  applyPipelineReply,
  createInitialPipelineState,
  createInitialStopList,
  addStopPhone,
  markPipelineMoved,
  normalizePipelineState,
  normalizeStopList,
  parsePipelineInput,
  recordPipelineText,
  updatePipelinePerson,
  upsertPipelinePerson,
} from "./iecPipeline";
import type { PipelinePerson, PipelinePersonInput, PipelineReplyClass, PipelineState, PipelineStatus, StopListState } from "./iecPipelineTypes";
import {
  RECORD_CACHE_MS,
  bumpFileVersion,
  bumpRedisVersion,
  readFileVersion,
  readJsonFile,
  readRedisVersion,
  redisCommand,
  redisEnv,
  withFileLock,
  withRedisLock,
  writeJsonFile,
} from "./kvStore";
import { RECORD_VERSION_KEYS } from "./versions";

const STATE_KEY = "express-iec-outreach:v1";
const LOCK_KEY = "express-iec-outreach:lock";
const TEMPE_STATE_KEY = "express-office-pipeline:v1:tempe";
const TEMPE_LOCK_KEY = "express-office-pipeline:lock:tempe";
const STOP_KEY = "express-iec-stop:v1";
const STOP_LOCK = "express-iec-stop:lock";

function clock(): Clock {
  return { now: new Date(), id: () => randomUUID() };
}

export type PipelineRepository = {
  kind: "redis" | "file";
  read(): Promise<PipelineState>;
  write(state: PipelineState): Promise<void>;
  upsert(body: unknown, extras?: { source?: string; doNotAutoText?: boolean }): Promise<{ person: PipelinePerson; created: boolean }>;
  update(id: string, body: Partial<PipelinePersonInput> & { status?: PipelineStatus }): Promise<PipelinePerson>;
  markMoved(id: string, candidateId: string): Promise<PipelinePerson>;
  recordText(
    id: string,
    log: { body: string; status: "sent" | "queued" | "skipped" | "failed"; reason: string; whippyMessageId?: string | null },
  ): Promise<void>;
  applyReply(phone: string, text: string, replyClass: PipelineReplyClass): Promise<PipelinePerson | null>;
  setQueued(queued: PipelineState["queuedBulk"]): Promise<void>;
};

function pipelineFilePath(): string {
  if (process.env.IEC_PIPELINE_FILE) return process.env.IEC_PIPELINE_FILE;
  return path.join(process.cwd(), "data", "iec-pipeline.json");
}

function tempePipelineFilePath(): string {
  if (process.env.TEMPE_PIPELINE_FILE) return process.env.TEMPE_PIPELINE_FILE;
  return path.join(process.cwd(), "data", "tempe-pipeline.json");
}

function stopFilePath(): string {
  if (process.env.IEC_STOP_FILE) return process.env.IEC_STOP_FILE;
  return path.join(process.cwd(), "data", "iec-stop.json");
}

function createRepo(
  kind: PipelineRepository["kind"],
  read: () => Promise<PipelineState>,
  write: (state: PipelineState) => Promise<void>,
  locked: <T>(change: () => Promise<T>) => Promise<T>,
): PipelineRepository {
  const mutate = async <T>(change: (state: PipelineState, now: Clock) => { state: PipelineState; value: T }): Promise<T> => {
    return locked(async () => {
      const current = await read();
      const result = change(current, clock());
      await write(result.state);
      return result.value;
    });
  };
  return {
    kind,
    read,
    write,
    upsert: (body, extras) =>
      mutate((state, now) => {
        const result = upsertPipelinePerson(state, parsePipelineInput(body), now, extras);
        return { state: result.state, value: { person: result.person, created: result.created } };
      }),
    update: (id, body) =>
      mutate((state, now) => {
        const result = updatePipelinePerson(state, id, body, now);
        return { state: result.state, value: result.person };
      }),
    markMoved: (id, candidateId) =>
      mutate((state, now) => {
        const result = markPipelineMoved(state, id, candidateId, now);
        return { state: result.state, value: result.person };
      }),
    recordText: (id, log) =>
      mutate((state, now) => ({ state: recordPipelineText(state, id, log, now), value: undefined })),
    applyReply: (phone, text, replyClass) =>
      mutate((state, now) => {
        const result = applyPipelineReply(state, phone, text, replyClass, now);
        return { state: result.state, value: result.person };
      }),
    setQueued: (queued) =>
      mutate((state, now) => ({
        state: { ...state, queuedBulk: queued, updatedAt: now.now.toISOString() },
        value: undefined,
      })),
  };
}

let pipelineSingleton: PipelineRepository | null = null;
let tempePipelineSingleton: PipelineRepository | null = null;
let stopSingleton: { read(): Promise<StopListState>; add(phone: string): Promise<StopListState> } | null = null;

type PipelineCache = { version: string; loadedAt: number; state: PipelineState };
const pipelineCaches = new Map<string, PipelineCache>();

function cachedPipeline(cacheKey: string, version: string): PipelineState | null {
  const slot = pipelineCaches.get(cacheKey);
  if (!slot) return null;
  if (slot.version !== version) return null;
  if (Date.now() - slot.loadedAt > RECORD_CACHE_MS) return null;
  return slot.state;
}

function rememberPipeline(cacheKey: string, version: string, state: PipelineState) {
  pipelineCaches.set(cacheKey, { version, loadedAt: Date.now(), state });
}

function pipelineVersionName(stateKey: string): "pipeline" | "tempePipeline" {
  return stateKey === TEMPE_STATE_KEY ? "tempePipeline" : "pipeline";
}

function openPipelineRepository(stateKey: string, lockKey: string, filePath: string): PipelineRepository {
  const env = redisEnv();
  const versionName = pipelineVersionName(stateKey);
  if (env) {
    const readFull = async () => {
      const result = await redisCommand(env, ["GET", stateKey]);
      if (typeof result !== "string" || !result) return createInitialPipelineState();
      try {
        return normalizePipelineState(JSON.parse(result));
      } catch {
        return createInitialPipelineState();
      }
    };
    const read = async () => {
      const version = await readRedisVersion(env, RECORD_VERSION_KEYS[versionName]);
      const cached = cachedPipeline(stateKey, version);
      if (cached) return cached;
      const state = await readFull();
      rememberPipeline(stateKey, version, state);
      return state;
    };
    const write = async (state: PipelineState) => {
      await redisCommand(env, ["SET", stateKey, JSON.stringify(state)]);
      await bumpRedisVersion(env, RECORD_VERSION_KEYS[versionName]);
      pipelineCaches.delete(stateKey);
    };
    return createRepo("redis", read, write, (change) =>
      withRedisLock(env, lockKey, "Someone else just updated the pipeline. Try that again.", async () => {
        pipelineCaches.delete(stateKey);
        return change();
      }),
    );
  }
  if (process.env.VERCEL) {
    throw new BoardError(
      "This deployment has no shared database yet. In Vercel, add Upstash Redis, connect it to the project, then redeploy.",
      503,
    );
  }
  const read = async () => {
    const version = await readFileVersion(filePath);
    const cached = cachedPipeline(filePath, version);
    if (cached) return cached;
    const state = await readJsonFile(filePath, createInitialPipelineState(), normalizePipelineState);
    rememberPipeline(filePath, version, state);
    return state;
  };
  const write = async (state: PipelineState) => {
    await writeJsonFile(filePath, state);
    await bumpFileVersion(filePath);
    pipelineCaches.delete(filePath);
  };
  return createRepo("file", read, write, (change) =>
    withFileLock(filePath, "The pipeline list is busy. Try again.", change),
  );
}

export function getPipelineRepository(): PipelineRepository {
  if (pipelineSingleton) return pipelineSingleton;
  pipelineSingleton = openPipelineRepository(STATE_KEY, LOCK_KEY, pipelineFilePath());
  return pipelineSingleton;
}

export function getOfficePipelineRepository(office: "tempe" | "mesa"): PipelineRepository {
  if (office === "mesa") return getPipelineRepository();
  if (tempePipelineSingleton) return tempePipelineSingleton;
  tempePipelineSingleton = openPipelineRepository(TEMPE_STATE_KEY, TEMPE_LOCK_KEY, tempePipelineFilePath());
  return tempePipelineSingleton;
}

export function getStopListStore() {
  if (stopSingleton) return stopSingleton;
  const env = redisEnv();
  if (env) {
    const read = async () => {
      const result = await redisCommand(env, ["GET", STOP_KEY]);
      if (typeof result !== "string" || !result) return createInitialStopList();
      try {
        return normalizeStopList(JSON.parse(result));
      } catch {
        return createInitialStopList();
      }
    };
    stopSingleton = {
      read,
      add: async (phone: string) =>
        withRedisLock(env, STOP_LOCK, "The stop list is busy. Try again.", async () => {
          const next = addStopPhone(await read(), phone);
          await redisCommand(env, ["SET", STOP_KEY, JSON.stringify(next)]);
          return next;
        }),
    };
    return stopSingleton;
  }
  if (process.env.VERCEL) {
    throw new BoardError(
      "This deployment has no shared database yet. In Vercel, add Upstash Redis, connect it to the project, then redeploy.",
      503,
    );
  }
  const filePath = stopFilePath();
  const read = () => readJsonFile(filePath, createInitialStopList(), normalizeStopList);
  stopSingleton = {
    read,
    add: (phone: string) =>
      withFileLock(filePath, "The stop list is busy. Try again.", async () => {
        const next = addStopPhone(await read(), phone);
        await writeJsonFile(filePath, next);
        return next;
      }),
  };
  return stopSingleton;
}

export function resetPipelineStoresForTests() {
  pipelineSingleton = null;
  tempePipelineSingleton = null;
  stopSingleton = null;
  pipelineCaches.clear();
}
