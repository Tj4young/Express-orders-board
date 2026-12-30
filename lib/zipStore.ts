import "server-only";

import { randomUUID } from "crypto";
import path from "path";

import { BoardError } from "./board";
import type { Clock } from "./iec";
import { bumpFileVersion, bumpRedisVersion, readJsonFile, redisCommand, redisEnv, withFileLock, withRedisLock, writeJsonFile } from "./kvStore";
import { RECORD_VERSION_KEYS } from "./versions";
import type { OfficeId } from "./types";
import {
  createInitialZipState,
  normalizeZipState,
  parseZipApplicantInput,
  recordZipText,
  setZipApplicantStatus,
  upsertZipApplicant,
  zipLockKey,
  zipRedisKey,
} from "./zipApplicants";
import type { ZipApplicant, ZipApplicantStatus, ZipOfficeState } from "./zipTypes";

function clock(): Clock {
  return { now: new Date(), id: () => randomUUID() };
}

export type ZipRepository = {
  kind: "redis" | "file";
  office: OfficeId;
  read(): Promise<ZipOfficeState>;
  write(state: ZipOfficeState): Promise<void>;
  upsert(body: unknown): Promise<{ applicant: ZipApplicant; created: boolean }>;
  setStatus(
    id: string,
    status: ZipApplicantStatus,
    extras?: { pipelinePersonId?: string | null; inquiryId?: string | null },
  ): Promise<ZipApplicant>;
  recordText(id: string, entry: { body: string; senderName: string }): Promise<ZipApplicant>;
};

function zipFilePath(office: OfficeId): string {
  const override = office === "tempe" ? process.env.ZIP_FILE_TEMPE : process.env.ZIP_FILE_MESA;
  if (override) return override;
  return path.join(process.cwd(), "data", `zip-applicants-${office}.json`);
}

function createRepo(
  office: OfficeId,
  kind: ZipRepository["kind"],
  read: () => Promise<ZipOfficeState>,
  write: (state: ZipOfficeState) => Promise<void>,
  locked: <T>(change: () => Promise<T>) => Promise<T>,
): ZipRepository {
  const mutate = async <T>(change: (state: ZipOfficeState, now: Clock) => { state: ZipOfficeState; value: T }): Promise<T> => {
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
    write,
    upsert: (body) =>
      mutate((state, now) => {
        const result = upsertZipApplicant(state, parseZipApplicantInput(body, now.now), now);
        return { state: result.state, value: { applicant: result.applicant, created: result.created } };
      }),
    setStatus: (id, status, extras) =>
      mutate((state, now) => {
        const result = setZipApplicantStatus(state, id, status, now, extras);
        return { state: result.state, value: result.applicant };
      }),
    recordText: (id, entry) =>
      mutate((state, now) => {
        const result = recordZipText(state, id, entry, now);
        return { state: result.state, value: result.applicant };
      }),
  };
}

const singletons: Partial<Record<OfficeId, ZipRepository>> = {};

export function getZipRepository(office: OfficeId): ZipRepository {
  const existing = singletons[office];
  if (existing) return existing;
  const env = redisEnv();
  if (env) {
    const key = zipRedisKey(office);
    const read = async () => {
      const result = await redisCommand(env, ["GET", key]);
      if (typeof result !== "string" || !result) return createInitialZipState(office);
      try {
        return normalizeZipState(JSON.parse(result), office);
      } catch {
        return createInitialZipState(office);
      }
    };
    const write = async (state: ZipOfficeState) => {
      await redisCommand(env, ["SET", key, JSON.stringify({ ...state, office })]);
      await bumpRedisVersion(env, office === "tempe" ? RECORD_VERSION_KEYS.zipTempe : RECORD_VERSION_KEYS.zipMesa);
    };
    const repo = createRepo(office, "redis", read, write, (change) =>
      withRedisLock(env, zipLockKey(office), "Someone else just updated ZipRecruiter. Try that again.", change),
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
  const filePath = zipFilePath(office);
  const read = () => readJsonFile(filePath, createInitialZipState(office), (raw) => normalizeZipState(raw, office));
  const write = async (state: ZipOfficeState) => {
    await writeJsonFile(filePath, { ...state, office });
    await bumpFileVersion(filePath);
  };
  const repo = createRepo(office, "file", read, write, (change) =>
    withFileLock(filePath, "The ZipRecruiter list is busy. Try again.", change),
  );
  singletons[office] = repo;
  return repo;
}

export function resetZipStoresForTests() {
  delete singletons.tempe;
  delete singletons.mesa;
}
