import { candidateName, normalizeUsPhone } from "./iec";
import type { IecCandidate, IecOutcome } from "./iecTypes";

export type PriorHistoryItem = {
  id: string;
  date: string;
  result: string;
  severe: boolean;
};

export type PriorSummary = {
  count: number;
  lastResult: string;
  dates: string[];
  severe: boolean;
  history: PriorHistoryItem[];
  message: string;
};

export type PriorIndexEntry = {
  id: string;
  phone: string;
  firstName: string;
  lastName: string;
  office: IecCandidate["office"];
  date: string;
  result: string;
  severe: boolean;
};

export function priorResultLabel(candidate: Pick<IecCandidate, "outcome" | "confirmationStatus">): string {
  if (candidate.outcome === "hired") return "Hired";
  if (candidate.outcome === "not_selected") return "Not hired";
  if (candidate.outcome === "no_show") return "NCNS";
  if (candidate.outcome === "withdrew") return "Withdrew";
  if (candidate.confirmationStatus === "declined") return "Not confirmed";
  if (candidate.confirmationStatus === "confirmed") return "Confirmed";
  return "Pending";
}

function isSevere(outcome: IecOutcome): boolean {
  return outcome === "no_show" || outcome === "not_selected";
}

function historyDate(candidate: IecCandidate): string {
  return candidate.iecInterviewDate || candidate.expressInterviewDate || candidate.createdAt.slice(0, 10);
}

function nameKey(firstName: string, lastName: string): string {
  return `${firstName.trim().toLowerCase()}|${lastName.trim().toLowerCase()}`;
}

function tryPhone(value: string): string | null {
  try {
    return normalizeUsPhone(value);
  } catch {
    return null;
  }
}

function summarizePrior(history: PriorHistoryItem[]): PriorSummary | null {
  if (history.length === 0) return null;
  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date));
  const last = sorted[sorted.length - 1]!;
  const dates = [...new Set(sorted.map((item) => item.date))];
  return {
    count: sorted.length,
    lastResult: last.result,
    dates,
    severe: sorted.some((item) => item.severe),
    history: sorted,
    message: `Submitted to IEC before: ${dates.join(", ")} — ${last.result}`,
  };
}

export function priorEntriesFromCandidates(candidates: IecCandidate[]): PriorIndexEntry[] {
  return candidates.map((candidate) => ({
    id: candidate.id,
    phone: candidate.phone,
    firstName: candidate.firstName,
    lastName: candidate.lastName,
    office: candidate.office,
    date: historyDate(candidate),
    result: priorResultLabel(candidate),
    severe: isSevere(candidate.outcome),
  }));
}

export function findPriorSubmissions(
  candidates: IecCandidate[],
  person: { phone?: string; firstName?: string; lastName?: string; excludeId?: string },
): PriorSummary | null {
  return findPriorFromEntries(priorEntriesFromCandidates(candidates), person);
}

export function findPriorFromEntries(
  entries: PriorIndexEntry[],
  person: { phone?: string; firstName?: string; lastName?: string; excludeId?: string },
): PriorSummary | null {
  const phone = person.phone ? tryPhone(person.phone) : null;
  const pool = entries.filter((entry) => entry.id !== person.excludeId);
  let matches = phone ? pool.filter((entry) => entry.phone === phone) : [];
  if (matches.length === 0 && person.firstName?.trim()) {
    const key = nameKey(person.firstName, person.lastName ?? "");
    matches = pool.filter((entry) => nameKey(entry.firstName, entry.lastName) === key);
  }
  return summarizePrior(
    matches.map((entry) => ({
      id: entry.id,
      date: entry.date,
      result: entry.result,
      severe: entry.severe,
    })),
  );
}

export function priorTooltip(summary: PriorSummary): string {
  return summary.history.map((item) => `${item.date}: ${item.result}`).join(" · ");
}

export function attachPriorSummaries<T extends IecCandidate>(
  rows: T[],
  history: IecCandidate[],
): Array<T & { prior: PriorSummary | null }> {
  return attachPriorFromEntries(rows, priorEntriesFromCandidates(history));
}

export function attachPriorFromEntries<T extends IecCandidate>(
  rows: T[],
  entries: PriorIndexEntry[],
): Array<T & { prior: PriorSummary | null }> {
  return rows.map((row) => ({
    ...row,
    prior: findPriorFromEntries(entries, {
      phone: row.phone,
      firstName: row.firstName,
      lastName: row.lastName,
      excludeId: row.id,
    }),
  }));
}

export function priorForPerson(
  history: IecCandidate[],
  person: { phone?: string; firstName?: string; lastName?: string; excludeId?: string },
): PriorSummary | null {
  return findPriorSubmissions(history, person);
}

export function priorForPersonFromEntries(
  entries: PriorIndexEntry[],
  person: { phone?: string; firstName?: string; lastName?: string; excludeId?: string },
): PriorSummary | null {
  return findPriorFromEntries(entries, person);
}

/** Matches panel flags: look up IEC rows by phone and keep the prior attached to the latest matching row. */
export function priorFlagsForPhones(entries: PriorIndexEntry[], phones: string[]): Record<string, PriorSummary | null> {
  const flags: Record<string, PriorSummary | null> = {};
  for (const raw of phones) {
    const phone = tryPhone(raw) ?? raw;
    const matches = entries.filter((entry) => entry.phone === phone);
    if (matches.length === 0) {
      flags[raw] = null;
      continue;
    }
    const latest = matches[matches.length - 1]!;
    flags[raw] = findPriorFromEntries(entries, {
      phone: latest.phone,
      firstName: latest.firstName,
      lastName: latest.lastName,
      excludeId: latest.id,
    });
  }
  return flags;
}

export function candidateDisplayName(candidate: Pick<IecCandidate, "firstName" | "lastName">): string {
  return candidateName(candidate);
}
