import "server-only";

import { randomUUID } from "crypto";
import path from "path";

import { BoardError } from "./board";
import {
  addInquiryNote,
  createInitialInquiryState,
  inquiryLockKey,
  inquiryRedisKey,
  normalizeInquiryState,
  parseInquiryInput,
  recordInquiryText,
  setInquiryStatus,
  upsertInquiry,
} from "./inquiries";
import { bumpFileVersion, bumpRedisVersion, readJsonFile, redisCommand, redisEnv, withFileLock, withRedisLock, writeJsonFile } from "./kvStore";
import { RECORD_VERSION_KEYS } from "./versions";
import type { Clock } from "./schedule";
import type { InquiryStatus, OfficeInquiryState, SchedulerInquiry } from "./scheduleTypes";
import type { OfficeId } from "./types";

function clock(): Clock {
  return { now: new Date(), id: () => randomUUID() };
}

export type InquiryRepository = {
  kind: "redis" | "file";
  office: OfficeId;
  read(): Promise<OfficeInquiryState>;
  upsert(body: unknown): Promise<{ inquiry: SchedulerInquiry; created: boolean }>;
  addNote(id: string, note: { author: string; text: string }): Promise<SchedulerInquiry>;
  setStatus(id: string, status: InquiryStatus, extras?: { bookingId?: string | null }): Promise<SchedulerInquiry>;
  recordText(id: string, entry: { body: string; senderName: string }): Promise<SchedulerInquiry>;
};

function inquiryFilePath(office: OfficeId): string {
  const override = office === "tempe" ? process.env.INQUIRY_FILE_TEMPE : process.env.INQUIRY_FILE_MESA;
  if (override) return override;
  return path.join(process.cwd(), "data", `scheduler-inquiries-${office}.json`);
}

function createRepo(
  office: OfficeId,
  kind: InquiryRepository["kind"],
  read: () => Promise<OfficeInquiryState>,
  write: (state: OfficeInquiryState) => Promise<void>,
  locked: <T>(change: () => Promise<T>) => Promise<T>,
): InquiryRepository {
  const mutate = async <T>(
    change: (state: OfficeInquiryState, now: Clock) => { state: OfficeInquiryState; value: T },
  ): Promise<T> => {
    return locked(async () => {
      const current = await read();
      const result = change(current, clock());
      await write(result.state);
      return result.value;
    });
  };
  return {
    kind,
    office,
    read,
    upsert: (body) =>
      mutate((state, now) => {
        const result = upsertInquiry(state, parseInquiryInput({ ...(body as object), office }, now.now), now);
        return { state: result.state, value: { inquiry: result.inquiry, created: result.created } };
      }),
    addNote: (id, note) =>
      mutate((state, now) => {
        const result = addInquiryNote(state, id, note, now);
        return { state: result.state, value: result.inquiry };
      }),
    setStatus: (id, status, extras) =>
      mutate((state, now) => {
        const result = setInquiryStatus(state, id, status, now, extras);
        return { state: result.state, value: result.inquiry };
      }),
    recordText: (id, entry) =>
      mutate((state, now) => {
        const result = recordInquiryText(state, id, entry, now);
        return { state: result.state, value: result.inquiry };
      }),
  };
}

const singletons: Partial<Record<OfficeId, InquiryRepository>> = {};

export function getInquiryRepository(office: OfficeId): InquiryRepository {
  const existing = singletons[office];
  if (existing) return existing;
  const env = redisEnv();
  if (env) {
    const key = inquiryRedisKey(office);
    const read = async () => {
      const result = await redisCommand(env, ["GET", key]);
      if (typeof result !== "string" || !result) return createInitialInquiryState(office);
      try {
        return normalizeInquiryState(JSON.parse(result), office);
      } catch {
        return createInitialInquiryState(office);
      }
    };
    const write = async (state: OfficeInquiryState) => {
      await redisCommand(env, ["SET", key, JSON.stringify({ ...state, office })]);
      await bumpRedisVersion(env, office === "tempe" ? RECORD_VERSION_KEYS.inquiriesTempe : RECORD_VERSION_KEYS.inquiriesMesa);
    };
    const repo = createRepo(office, "redis", read, write, (change) =>
      withRedisLock(env, inquiryLockKey(office), "Someone else just updated inquiries. Try that again.", change),
    );
    singletons[office] = repo;
    return repo;
  }
  if (process.env.VERCEL) {
    throw new BoardError(
      "This deployment has no shared database yet. In Vercel, add Upstash Redis, connect it to the project, then redeploy.",
      503,
    );
  }
  const filePath = inquiryFilePath(office);
  const read = () => readJsonFile(filePath, createInitialInquiryState(office), (raw) => normalizeInquiryState(raw, office));
  const write = async (state: OfficeInquiryState) => {
    await writeJsonFile(filePath, { ...state, office });
    await bumpFileVersion(filePath);
  };
  const repo = createRepo(office, "file", read, write, (change) =>
    withFileLock(filePath, "The inquiry list is busy. Try again.", change),
  );
  singletons[office] = repo;
  return repo;
}

export function resetInquiryStoresForTests() {
  delete singletons.tempe;
  delete singletons.mesa;
}
