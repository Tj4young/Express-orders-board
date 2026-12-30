import type { IecAdapter, IecCandidateView } from "./types";

async function optionalImport(specifier: string): Promise<Record<string, unknown> | null> {
  try {
    return (await import(specifier)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function asCandidate(value: unknown): IecCandidateView | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.firstName !== "string") return null;
  return {
    id: row.id,
    firstName: row.firstName,
    lastName: typeof row.lastName === "string" ? row.lastName : "",
    phone: typeof row.phone === "string" ? row.phone : "",
    email: typeof row.email === "string" ? row.email : "",
    office: typeof row.office === "string" ? row.office : "",
    positionType: typeof row.positionType === "string" ? row.positionType : "",
    position: typeof row.position === "string" ? row.position : "",
    payRate: typeof row.payRate === "string" ? row.payRate : "",
    recruiterId: typeof row.recruiterId === "string" ? row.recruiterId : "",
    expressInterviewDate: typeof row.expressInterviewDate === "string" ? row.expressInterviewDate : null,
    expressInterviewTime: typeof row.expressInterviewTime === "string" ? row.expressInterviewTime : null,
    iecInterviewDate: typeof row.iecInterviewDate === "string" ? row.iecInterviewDate : null,
    iecInterviewTime: typeof row.iecInterviewTime === "string" ? row.iecInterviewTime : null,
    confirmationStatus: typeof row.confirmationStatus === "string" ? row.confirmationStatus : "pending",
    outcome: typeof row.outcome === "string" ? row.outcome : "pending",
    hireDetails: row.hireDetails && typeof row.hireDetails === "object" ? (row.hireDetails as Record<string, unknown>) : null,
    notes: typeof row.notes === "string" ? row.notes : "",
  };
}

function matchesQuery(candidate: IecCandidateView, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = `${candidate.firstName} ${candidate.lastName} ${candidate.phone} ${candidate.position}`.toLowerCase();
  return haystack.includes(needle);
}

/**
 * Loads IEC helpers only when PR #14's libs exist.
 * Dynamic paths keep this file compiling on main before those modules land.
 */
export async function loadIecAdapter(): Promise<IecAdapter | null> {
  const storeId = ["..", "iecStore"].join("/");
  const infoId = ["..", "iecInfoStore"].join("/");
  const storeMod = await optionalImport(storeId);
  const infoMod = await optionalImport(infoId);
  if (!storeMod || typeof storeMod.getIecRepository !== "function") return null;

  const getIecRepository = storeMod.getIecRepository as () => {
    list: (filters?: Record<string, unknown>) => Promise<unknown[]>;
    create: (body: unknown) => Promise<{ candidate: unknown }>;
    update: (id: string, body: unknown) => Promise<{ candidate: unknown }>;
  };

  return {
    async listCandidates(filters = {}) {
      const repo = getIecRepository();
      const listed = await repo.list({
        office: filters.office === "tempe" || filters.office === "mesa" ? filters.office : undefined,
        iecDate: filters.iecDate,
      });
      return listed
        .map(asCandidate)
        .filter((item): item is IecCandidateView => Boolean(item))
        .filter((item) => matchesQuery(item, filters.query ?? ""))
        .filter((item) =>
          filters.confirmationStatus ? item.confirmationStatus === filters.confirmationStatus : true,
        );
    },
    async getInfo() {
      if (!infoMod || typeof infoMod.readIecInfo !== "function") return {};
      const info = await (infoMod.readIecInfo as () => Promise<unknown>)();
      return info && typeof info === "object" ? (info as Record<string, unknown>) : {};
    },
    async createCandidate(body) {
      const created = await getIecRepository().create(body);
      const candidate = asCandidate(created.candidate);
      if (!candidate) throw new Error("The IEC candidate didn't save.");
      return candidate;
    },
    async updateCandidate(id, body) {
      const updated = await getIecRepository().update(id, body);
      const candidate = asCandidate(updated.candidate);
      if (!candidate) throw new Error("The IEC candidate didn't save.");
      return candidate;
    },
  };
}
