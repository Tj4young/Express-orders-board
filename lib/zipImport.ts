import { BoardError } from "./board";
import type { Clock } from "./iec";
import type { OfficeId } from "./types";
import { parseOfficeId, parseZipApplicantInput, upsertZipApplicant, zipDedupeKey } from "./zipApplicants";
import type { ZipOfficeState } from "./zipTypes";

export type ZipImportCounts = {
  office: OfficeId;
  dryRun: boolean;
  new: number;
  updated: number;
  skipped: number;
  invalid: number;
  errors: Array<{ row: number; error: string }>;
};

export function parseZipImportPayload(raw: unknown): { office: OfficeId; dryRun: boolean; applicants: unknown[] } {
  if (!raw || typeof raw !== "object") throw new BoardError("Send JSON with office and applicants.");
  const body = raw as { office?: unknown; dryRun?: unknown; applicants?: unknown };
  const office = parseOfficeId(body.office);
  const dryRun = body.dryRun === true;
  if (!Array.isArray(body.applicants)) throw new BoardError("Send an applicants list.");
  return { office, dryRun, applicants: body.applicants };
}

export function importZipApplicants(
  state: ZipOfficeState,
  applicants: unknown[],
  clock: Clock,
  dryRun: boolean,
): { state: ZipOfficeState; result: ZipImportCounts } {
  let next = state;
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let invalid = 0;
  const errors: Array<{ row: number; error: string }> = [];
  const seen = new Set<string>();

  applicants.forEach((row, index) => {
    const rowNumber = index + 1;
    try {
      const input = parseZipApplicantInput(row, clock.now);
      const key = zipDedupeKey(input.phone, input.jobId);
      if (seen.has(key)) {
        skipped += 1;
        return;
      }
      seen.add(key);
      const existing = next.applicants.some(
        (applicant) => zipDedupeKey(applicant.phone, applicant.jobId) === key,
      );
      if (dryRun) {
        if (existing) updated += 1;
        else created += 1;
        return;
      }
      const saved = upsertZipApplicant(next, input, clock);
      next = saved.state;
      if (saved.created) created += 1;
      else updated += 1;
    } catch (error) {
      invalid += 1;
      errors.push({
        row: rowNumber,
        error: error instanceof Error ? error.message : "That applicant could not be imported.",
      });
    }
  });

  return {
    state: next,
    result: {
      office: state.office,
      dryRun,
      new: created,
      updated,
      skipped,
      invalid,
      errors,
    },
  };
}
