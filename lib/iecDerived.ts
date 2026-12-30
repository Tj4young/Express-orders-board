import { isUpcomingIecClass, todayPhoenix } from "./iec";
import { priorEntriesFromCandidates, type PriorIndexEntry } from "./iecPrior";
import { addDays } from "./time";
import type { IecCandidate, IecPipelineState } from "./iecTypes";

export const IEC_SUMMARY_KEY = "express-iec-pipeline:summary:v1";
export const IEC_PRIOR_INDEX_KEY = "express-iec-prior-index:v1";
export const IEC_SUMMARY_DAYS = 14;

export type IecSummaryRecord = {
  schemaVersion: 1;
  version: string;
  updatedAt: string;
  builtOn: string;
  total: number;
  upcoming: number;
  history: number;
  last14Days: number;
  candidates: IecCandidate[];
};

export type IecPriorIndexRecord = {
  schemaVersion: 1;
  version: string;
  updatedAt: string;
  entries: PriorIndexEntry[];
};

function candidateDates(candidate: IecCandidate): string[] {
  return [
    candidate.iecInterviewDate,
    candidate.expressInterviewDate,
    candidate.hireDetails?.startDate || null,
    candidate.createdAt.slice(0, 10),
    candidate.updatedAt.slice(0, 10),
  ].filter((day): day is string => Boolean(day));
}

export function candidateInSummary(candidate: IecCandidate, today: string): boolean {
  if (isUpcomingIecClass(candidate, today)) return true;
  const cutoff = addDays(today, -IEC_SUMMARY_DAYS);
  return candidateDates(candidate).some((day) => day >= cutoff);
}

export function buildIecSummary(state: IecPipelineState, today = todayPhoenix(), version = "0"): IecSummaryRecord {
  const candidates = state.candidates.filter((candidate) => candidateInSummary(candidate, today));
  const upcoming = state.candidates.filter((candidate) => isUpcomingIecClass(candidate, today)).length;
  return {
    schemaVersion: 1,
    version,
    updatedAt: state.updatedAt,
    builtOn: today,
    total: state.candidates.length,
    upcoming,
    history: state.candidates.length - upcoming,
    last14Days: candidates.length,
    candidates,
  };
}

export function buildPriorIndex(state: IecPipelineState, version = "0"): IecPriorIndexRecord {
  return {
    schemaVersion: 1,
    version,
    updatedAt: state.updatedAt,
    entries: priorEntriesFromCandidates(state.candidates),
  };
}

export function normalizeIecSummary(raw: unknown): IecSummaryRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<IecSummaryRecord>;
  if (!Array.isArray(value.candidates)) return null;
  return {
    schemaVersion: 1,
    version: typeof value.version === "string" && value.version ? value.version : "0",
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date().toISOString(),
    builtOn: typeof value.builtOn === "string" ? value.builtOn : todayPhoenix(),
    total: typeof value.total === "number" ? value.total : value.candidates.length,
    upcoming: typeof value.upcoming === "number" ? value.upcoming : 0,
    history: typeof value.history === "number" ? value.history : 0,
    last14Days: typeof value.last14Days === "number" ? value.last14Days : value.candidates.length,
    candidates: value.candidates,
  };
}

export function normalizePriorIndex(raw: unknown): IecPriorIndexRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<IecPriorIndexRecord>;
  if (!Array.isArray(value.entries)) return null;
  return {
    schemaVersion: 1,
    version: typeof value.version === "string" && value.version ? value.version : "0",
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date().toISOString(),
    entries: value.entries.filter((entry) => entry && typeof entry.id === "string" && typeof entry.phone === "string"),
  };
}

export function interviewPhonesFromIndex(index: IecPriorIndexRecord, office?: "tempe" | "mesa"): Set<string> {
  return new Set(
    index.entries.filter((entry) => !office || entry.office === office).map((entry) => entry.phone),
  );
}
