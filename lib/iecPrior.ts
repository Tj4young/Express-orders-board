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

export function findPriorSubmissions(
  candidates: IecCandidate[],
  person: { phone?: string; firstName?: string; lastName?: string; excludeId?: string },
): PriorSummary | null {
  const phone = person.phone ? tryPhone(person.phone) : null;
  const pool = candidates.filter((candidate) => candidate.id !== person.excludeId);
  let matches = phone ? pool.filter((candidate) => candidate.phone === phone) : [];
  if (matches.length === 0 && person.firstName?.trim()) {
    const key = nameKey(person.firstName, person.lastName ?? "");
    matches = pool.filter((candidate) => nameKey(candidate.firstName, candidate.lastName) === key);
  }
  if (matches.length === 0) return null;
  const history = matches
    .map((candidate) => ({
      id: candidate.id,
      date: historyDate(candidate),
      result: priorResultLabel(candidate),
      severe: isSevere(candidate.outcome),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const last = history[history.length - 1]!;
  const dates = [...new Set(history.map((item) => item.date))];
  return {
    count: history.length,
    lastResult: last.result,
    dates,
    severe: history.some((item) => item.severe),
    history,
    message: `Submitted to IEC before: ${dates.join(", ")} — ${last.result}`,
  };
}

export function priorTooltip(summary: PriorSummary): string {
  return summary.history.map((item) => `${item.date}: ${item.result}`).join(" · ");
}

export function attachPriorSummaries<T extends IecCandidate>(
  rows: T[],
  history: IecCandidate[],
): Array<T & { prior: PriorSummary | null }> {
  return rows.map((row) => ({
    ...row,
    prior: findPriorSubmissions(history, {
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

export function candidateDisplayName(candidate: Pick<IecCandidate, "firstName" | "lastName">): string {
  return candidateName(candidate);
}
