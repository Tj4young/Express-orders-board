import "server-only";

import { randomUUID } from "crypto";
import path from "path";

import { BoardError } from "./board";
import { bumpFileVersion, bumpRedisVersion, readJsonFile, redisCommand, redisEnv, withFileLock, withRedisLock, writeJsonFile } from "./kvStore";
import { RECORD_VERSION_KEYS } from "./versions";
import {
  bookSlot,
  cancelBooking,
  createInitialScheduleState,
  normalizeScheduleState,
  parseBookInput,
  parseScheduleConfig,
  rescheduleBooking,
  scheduleLockKey,
  scheduleRedisKey,
  setBookingStatus,
  updateScheduleConfig,
  type Clock,
} from "./schedule";
import type { BookingStatus, OfficeScheduleConfig, OfficeScheduleState, PhoneBooking } from "./scheduleTypes";
import type { OfficeId } from "./types";

function clock(): Clock {
  return { now: new Date(), id: () => randomUUID() };
}

export type ScheduleRepository = {
  kind: "redis" | "file";
  office: OfficeId;
  read(): Promise<OfficeScheduleState>;
  write(state: OfficeScheduleState): Promise<void>;
  saveConfig(body: unknown): Promise<OfficeScheduleConfig>;
  book(body: unknown): Promise<{ booking: PhoneBooking; created: boolean }>;
  cancel(lookup: { bookingId?: string; phone?: string; slotStart?: string }): Promise<PhoneBooking>;
  reschedule(
    lookup: { bookingId?: string; phone?: string; slotStart?: string },
    slotStart: string,
  ): Promise<PhoneBooking>;
  setStatus(id: string, status: BookingStatus, extras?: { iecCandidateId?: string | null }): Promise<PhoneBooking>;
};

function scheduleFilePath(office: OfficeId): string {
  const override = office === "tempe" ? process.env.SCHEDULE_FILE_TEMPE : process.env.SCHEDULE_FILE_MESA;
  if (override) return override;
  return path.join(process.cwd(), "data", `phone-interviews-${office}.json`);
}

function createRepo(
  office: OfficeId,
  kind: ScheduleRepository["kind"],
  read: () => Promise<OfficeScheduleState>,
  write: (state: OfficeScheduleState) => Promise<void>,
  locked: <T>(change: () => Promise<T>) => Promise<T>,
): ScheduleRepository {
  const mutate = async <T>(
    change: (state: OfficeScheduleState, now: Clock) => { state: OfficeScheduleState; value: T },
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
    write,
    saveConfig: (body) =>
      mutate((state, now) => {
        const config = parseScheduleConfig(body, state.config);
        return { state: updateScheduleConfig(state, config, now), value: config };
      }),
    book: (body) =>
      mutate((state, now) => {
        const result = bookSlot(state, parseBookInput({ ...(body as object), office }), now);
        return { state: result.state, value: { booking: result.booking, created: result.created } };
      }),
    cancel: (lookup) =>
      mutate((state, now) => {
        const result = cancelBooking(state, lookup, now);
        return { state: result.state, value: result.booking };
      }),
    reschedule: (lookup, slotStart) =>
      mutate((state, now) => {
        const result = rescheduleBooking(state, lookup, slotStart, now);
        return { state: result.state, value: result.booking };
      }),
    setStatus: (id, status, extras) =>
      mutate((state, now) => {
        const result = setBookingStatus(state, id, status, now, extras);
        return { state: result.state, value: result.booking };
      }),
  };
}

const singletons: Partial<Record<OfficeId, ScheduleRepository>> = {};

export function getScheduleRepository(office: OfficeId): ScheduleRepository {
  const existing = singletons[office];
  if (existing) return existing;
  const env = redisEnv();
  if (env) {
    const key = scheduleRedisKey(office);
    const read = async () => {
      const result = await redisCommand(env, ["GET", key]);
      if (typeof result !== "string" || !result) return createInitialScheduleState(office);
      try {
        return normalizeScheduleState(JSON.parse(result), office);
      } catch {
        return createInitialScheduleState(office);
      }
    };
    const write = async (state: OfficeScheduleState) => {
      await redisCommand(env, ["SET", key, JSON.stringify({ ...state, office })]);
      await bumpRedisVersion(env, office === "tempe" ? RECORD_VERSION_KEYS.scheduleTempe : RECORD_VERSION_KEYS.scheduleMesa);
    };
    const repo = createRepo(office, "redis", read, write, (change) =>
      withRedisLock(env, scheduleLockKey(office), "Someone else just updated phone interviews. Try that again.", change),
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
  const filePath = scheduleFilePath(office);
  const read = () => readJsonFile(filePath, createInitialScheduleState(office), (raw) => normalizeScheduleState(raw, office));
  const write = async (state: OfficeScheduleState) => {
    await writeJsonFile(filePath, { ...state, office });
    await bumpFileVersion(filePath);
  };
  const repo = createRepo(office, "file", read, write, (change) =>
    withFileLock(filePath, "The phone interview list is busy. Try again.", change),
  );
  singletons[office] = repo;
  return repo;
}

export function resetScheduleStoresForTests() {
  delete singletons.tempe;
  delete singletons.mesa;
}
