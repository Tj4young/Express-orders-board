import { BoardError } from "./board";
import { csvRowsToObjects, mapCsvRecord } from "./csv";
import { getClient } from "./clientConfig";
import {
  createCandidate,
  emptyMessages,
  normalizeUsPhone,
  parseCandidateInput,
  skippedMessages,
  type Clock,
} from "./iec";
import { inferPositionType, positionLabel } from "./iecOffices";
import { parsePipelineInput, upsertPipelinePerson } from "./iecPipeline";
import type { PipelineState } from "./iecPipelineTypes";
import type {
  IecCandidate,
  IecConfirmationStatus,
  IecOutcome,
  IecPipelineState,
  IecStage,
} from "./iecTypes";
import { xlsxToObjects } from "./xlsxLite";
import type { Recruiter } from "./types";

export type ImportKind = "candidates" | "pipeline";

export type ImportRowError = { row: number; error: string };

export type ImportResult = {
  kind: ImportKind;
  dryRun: boolean;
  added: number;
  updated: number;
  skipped: number;
  errors: ImportRowError[];
  preview: Array<Record<string, string>>;
  needsFixing: ImportRowError[];
};

const STAGE_MAP: Record<string, { stage: IecStage; confirmation: IecConfirmationStatus; outcome: IecOutcome }> = {
  "iec interview scheduled": { stage: "iec_scheduled", confirmation: "pending", outcome: "pending" },
  confirmed: { stage: "confirmed", confirmation: "confirmed", outcome: "pending" },
  "not confirmed": { stage: "not_confirmed", confirmation: "declined", outcome: "pending" },
  hired: { stage: "hired", confirmation: "confirmed", outcome: "hired" },
  "not selected": { stage: "not_selected", confirmation: "confirmed", outcome: "not_selected" },
  "no-show": { stage: "no_show", confirmation: "pending", outcome: "no_show" },
  "no show": { stage: "no_show", confirmation: "pending", outcome: "no_show" },
  withdrew: { stage: "withdrew", confirmation: "pending", outcome: "withdrew" },
};

export function mapStageString(value: string): { confirmation: IecConfirmationStatus; outcome: IecOutcome } {
  const key = value.trim().toLowerCase().replace(/[_]+/g, " ");
  const mapped = STAGE_MAP[key];
  if (!mapped) return { confirmation: "pending", outcome: "pending" };
  return { confirmation: mapped.confirmation, outcome: mapped.outcome };
}

export function rowsFromUnknown(input: unknown): Record<string, string>[] {
  if (Array.isArray(input)) {
    return input.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const record: Record<string, string> = {};
      for (const [key, value] of Object.entries(item as Record<string, unknown>)) {
        record[key] = value == null ? "" : String(value);
      }
      return [mapCsvRecord(record)];
    });
  }
  return [];
}

export function parseImportPayload(raw: string, contentType: string): { kind?: ImportKind; dryRun: boolean; rows: Record<string, string>[] } {
  const type = contentType.toLowerCase();
  if (type.includes("text/csv") || type.includes("application/csv")) {
    return { dryRun: false, rows: csvRowsToObjects(raw).map(mapCsvRecord) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    if (raw.includes(",")) return { dryRun: false, rows: csvRowsToObjects(raw).map(mapCsvRecord) };
    throw new BoardError("Send JSON or CSV.");
  }
  if (!parsed || typeof parsed !== "object") throw new BoardError("Missing import body.");
  const body = parsed as { kind?: unknown; dryRun?: unknown; rows?: unknown; csv?: unknown };
  const kind = body.kind === "pipeline" || body.kind === "candidates" ? body.kind : undefined;
  const dryRun = body.dryRun === true;
  if (typeof body.csv === "string") return { kind, dryRun, rows: csvRowsToObjects(body.csv).map(mapCsvRecord) };
  return { kind, dryRun, rows: rowsFromUnknown(body.rows) };
}

export function parseSpreadsheetBuffer(buffer: Buffer, filename: string): Record<string, string>[] {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    return xlsxToObjects(buffer).map(mapCsvRecord);
  }
  return csvRowsToObjects(buffer.toString("utf8")).map(mapCsvRecord);
}

function recruiterInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0] ?? "")
    .join("")
    .toLowerCase();
}

function recruiterFor(name: string, recruiters: Recruiter[]): Recruiter {
  const needle = name.trim().toLowerCase();
  const office = getClient("iec").office;
  if (needle) {
    const exact = recruiters.find((person) => person.name.toLowerCase() === needle || person.id === name.trim());
    if (exact) return exact;
    const byInitials = recruiters.filter(
      (person) => recruiterInitials(person.name) === needle || person.name.toLowerCase().startsWith(needle),
    );
    const mesa = byInitials.find((person) => person.office === office);
    if (mesa) return mesa;
    if (byInitials[0]) return byInitials[0];
  }
  return recruiters.find((person) => person.office === office) ?? recruiters[0];
}

export function normalizeImportTime(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) return trimmed;
  const match = /^(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?$/i.exec(trimmed);
  if (!match) return trimmed;
  let hours = Number(match[1]);
  const minutes = match[2] ?? "00";
  const suffix = match[3]?.toLowerCase();
  if (suffix === "pm" && hours < 12) hours += 12;
  if (suffix === "am" && hours === 12) hours = 0;
  return `${String(hours).padStart(2, "0")}:${minutes}`;
}

function yn(value: string | undefined): "Y" | "N" | "" {
  const normalized = (value ?? "").trim().toUpperCase();
  if (normalized === "Y" || normalized === "YES") return "Y";
  if (normalized === "N" || normalized === "NO") return "N";
  return "";
}

function submissionKey(phone: string, date: string | null, time: string | null): string {
  return `${phone}|${date ?? ""}|${time ?? ""}`;
}

function importedMessages(now: string, reminderSent: boolean): IecCandidate["messages"] {
  const messages = skippedMessages(now);
  if (reminderSent) {
    messages.reminder = { status: "sent", at: now, whippyMessageId: null, needsResend: false, error: null };
    messages.reminderMorning = { status: "sent", at: now, whippyMessageId: null, needsResend: false, error: null };
  }
  return messages;
}

function candidateFromRow(row: Record<string, string>, recruiters: Recruiter[]) {
  const recruiter = recruiterFor(row.recruiter ?? "", recruiters);
  const position = (row.position ?? "").trim();
  const positionType = position ? inferPositionType(position) : "other";
  const interviewDate = row.interview_date || null;
  const interviewTime = normalizeImportTime(row.interview_time ?? "") || (interviewDate ? "10:00" : null);
  const startDate = row.hire_or_start_date || "";
  const mapped = mapStageString(row.stage ?? "");
  const confirmed = yn(row.confirmed);
  if (confirmed === "Y") mapped.confirmation = "confirmed";
  if (confirmed === "N") mapped.confirmation = "declined";
  const input = parseCandidateInput(
    {
      firstName: row.first_name,
      lastName: row.last_name ?? "",
      phone: row.phone,
      email: row.email ?? "",
      office: getClient("iec").office,
      positionType: position ? positionType : "other",
      position: position ? (positionType === "other" ? position : positionLabel(positionType, position)) : "",
      recruiterId: recruiter.id,
      iecInterviewDate: interviewDate,
      iecInterviewTime: interviewTime,
      notes: [row.notes, row.source_tab ? `Tab ${row.source_tab}` : "", row.source_row ? `Row ${row.source_row}` : ""]
        .filter(Boolean)
        .join(" · "),
    },
    recruiters,
    { skipInterviewDayCheck: true, allowBlankLastName: true, allowBlankPosition: true },
  );
  return {
    input,
    mapped,
    startDate,
    onboarding: (row.onboarding ?? "").trim(),
    reminderSent: yn(row.reminder_sent) === "Y",
  };
}

export function importCandidates(
  state: IecPipelineState,
  rows: Record<string, string>[],
  recruiters: Recruiter[],
  clock: Clock,
  dryRun: boolean,
): { state: IecPipelineState; result: ImportResult } {
  const errors: ImportRowError[] = [];
  const preview: Array<Record<string, string>> = [];
  let added = 0;
  let updated = 0;
  let skipped = 0;
  let next = state;
  rows.forEach((row, index) => {
    const rowNumber = index + 2;
    try {
      if (!String(row.first_name ?? "").trim()) throw new BoardError("Enter a first name.");
      if (!row.phone) throw new BoardError("Enter a mobile phone number.");
      const phone = normalizeUsPhone(row.phone);
      const built = candidateFromRow(row, recruiters);
      const existing = next.candidates.find(
        (candidate) =>
          submissionKey(candidate.phone, candidate.iecInterviewDate, candidate.iecInterviewTime) ===
          submissionKey(phone, built.input.iecInterviewDate, built.input.iecInterviewTime),
      );
      preview.push({
        firstName: built.input.firstName,
        lastName: built.input.lastName,
        phone,
        action: existing ? "update" : "add",
      });
      if (dryRun) {
        if (existing) updated += 1;
        else added += 1;
        return;
      }
      const now = clock.now.toISOString();
      if (existing) {
        const patched: IecCandidate = {
          ...existing,
          ...built.input,
          confirmationStatus: built.mapped.confirmation,
          outcome: built.mapped.outcome,
          source: "import",
          doNotAutoText: true,
          onboarding: built.onboarding,
          messages: importedMessages(now, built.reminderSent),
          hireDetails:
            built.mapped.outcome === "hired"
              ? {
                  ...(existing.hireDetails ?? {
                    startDate: "",
                    startTime: "08:00",
                    arriveBy: "7:45AM",
                    hours: "",
                    startContact: "",
                    reportToLocation: "",
                    reportToContact: "",
                    payRate: built.input.payRate,
                    shift: "",
                    notes: "",
                  }),
                  startDate: built.startDate || existing.hireDetails?.startDate || "",
                }
              : existing.hireDetails,
          hiredAt: built.mapped.outcome === "hired" ? existing.hiredAt ?? now : existing.hiredAt,
          updatedAt: now,
        };
        next = {
          ...next,
          candidates: next.candidates.map((candidate) => (candidate.id === existing.id ? patched : candidate)),
          updatedAt: now,
        };
        updated += 1;
        return;
      }
      const created = createCandidate(next, built.input, clock);
      const candidate: IecCandidate = {
        ...created.candidate,
        confirmationStatus: built.mapped.confirmation,
        outcome: built.mapped.outcome,
        source: "import",
        doNotAutoText: true,
        onboarding: built.onboarding,
        messages: importedMessages(clock.now.toISOString(), built.reminderSent),
        hireDetails:
          built.mapped.outcome === "hired"
            ? {
                startDate: built.startDate,
                startTime: "08:00",
                arriveBy: "7:45AM",
                hours: "",
                startContact: "",
                reportToLocation: "",
                reportToContact: "",
                payRate: built.input.payRate,
                shift: "",
                notes: "",
              }
            : null,
        hiredAt: built.mapped.outcome === "hired" ? clock.now.toISOString() : null,
      };
      next = {
        ...created.state,
        candidates: created.state.candidates.map((item) => (item.id === candidate.id ? candidate : item)),
      };
      added += 1;
    } catch (error) {
      skipped += 1;
      errors.push({ row: rowNumber, error: error instanceof Error ? error.message : "That row could not be imported." });
    }
  });
  void emptyMessages;
  return {
    state: next,
    result: { kind: "candidates", dryRun, added, updated, skipped, errors, needsFixing: errors, preview: preview.slice(0, 25) },
  };
}

export function importPipelineRows(
  state: PipelineState,
  rows: Record<string, string>[],
  clock: Clock,
  dryRun: boolean,
  existingPhones: Set<string>,
): { state: PipelineState; result: ImportResult } {
  const errors: ImportRowError[] = [];
  const preview: Array<Record<string, string>> = [];
  let added = 0;
  let updated = 0;
  let skipped = 0;
  let next = state;
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    const rowNumber = index + 2;
    try {
      const input = parsePipelineInput({
        firstName: row.first_name,
        lastName: row.last_name ?? "",
        phone: row.phone,
        email: row.email ?? "",
        office: getClient("iec").office,
        positionInterest: row.position_interest || row.position || "",
        source: "import",
        dateSpokenTo: row.date_spoken_to ?? "",
        notes: [row.notes, row.source_tab ? `Tab ${row.source_tab}` : "", row.source_row ? `Row ${row.source_row}` : ""]
          .filter(Boolean)
          .join(" · "),
      });
      if (seen.has(input.phone)) {
        skipped += 1;
        preview.push({ firstName: input.firstName, phone: input.phone, action: "duplicate" });
        return;
      }
      seen.add(input.phone);
      const already = existingPhones.has(input.phone) || next.people.some((person) => person.phone === input.phone);
      preview.push({
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone,
        action: already ? "update" : "add",
      });
      if (dryRun) {
        if (already) updated += 1;
        else added += 1;
        return;
      }
      const saved = upsertPipelinePerson(next, input, clock, { source: "import" });
      next = saved.state;
      if (saved.created) added += 1;
      else updated += 1;
    } catch (error) {
      skipped += 1;
      errors.push({ row: rowNumber, error: error instanceof Error ? error.message : "That row could not be imported." });
    }
  });
  return {
    state: next,
    result: { kind: "pipeline", dryRun, added, updated, skipped, errors, needsFixing: errors, preview: preview.slice(0, 25) },
  };
}

export function previewAssistantPipelineImport(
  rows: Record<string, string>[],
  pipelinePhones: Set<string>,
  candidatePhones: Set<string>,
): {
  adds: Array<Record<string, string>>;
  duplicates: Array<Record<string, string>>;
  bad: ImportRowError[];
  needsFixing: ImportRowError[];
} {
  const adds: Array<Record<string, string>> = [];
  const duplicates: Array<Record<string, string>> = [];
  const bad: ImportRowError[] = [];
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    try {
      const input = parsePipelineInput({
        firstName: row.first_name || row.firstName,
        lastName: row.last_name || row.lastName || "",
        phone: row.phone,
        email: row.email ?? "",
        positionInterest: row.position_interest || row.position || "",
        notes: row.notes ?? "",
        source: "assistant",
      });
      const record = {
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone,
        email: input.email,
        positionInterest: input.positionInterest,
        notes: input.notes,
      };
      if (seen.has(input.phone) || pipelinePhones.has(input.phone)) {
        duplicates.push(record);
        return;
      }
      void candidatePhones;
      seen.add(input.phone);
      adds.push(record);
    } catch (error) {
      bad.push({ row: index + 2, error: error instanceof Error ? error.message : "Bad row." });
    }
  });
  return { adds, duplicates, bad, needsFixing: bad };
}
