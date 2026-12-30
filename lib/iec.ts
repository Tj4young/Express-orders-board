import { BoardError } from "./board";
import {
  IEC_DEFAULT_ARRIVE_BY,
  IEC_DEFAULT_DRESS_CODE,
  IEC_DEFAULT_HOURS,
  IEC_DEFAULT_PAY,
  IEC_DEFAULT_START_TIME,
  IEC_SITE,
  inferPositionType,
  positionLabel,
} from "./iecOffices";
import { isValidISODate } from "./time";
import type { OfficeId, Recruiter } from "./types";
import type {
  IecCandidate,
  IecCandidateInput,
  IecCandidatePatch,
  IecConfirmationStatus,
  IecHireDetails,
  IecListFilters,
  IecMessageKey,
  IecMessagePatch,
  IecMessageSendStatus,
  IecMessageStatus,
  IecOutcome,
  IecPipelineState,
  IecPositionType,
  IecStage,
} from "./iecTypes";

export {
  IEC_DEFAULT_ARRIVE_BY,
  IEC_DEFAULT_DRESS_CODE,
  IEC_DEFAULT_HOURS,
  IEC_DEFAULT_PAY,
  IEC_DEFAULT_START_TIME,
  IEC_INTERVIEW_CONTACTS,
  IEC_POSITION_TYPES,
  IEC_START_CONTACTS,
} from "./iecOffices";

export const IEC_POSITION_SUGGESTIONS = ["Admissions Representative", "Call Center Representative"];

const POSITION_TYPES: IecPositionType[] = ["gen_csr", "admissions", "financial_aid", "collections", "other"];

export const IEC_STAGE_LABELS: Record<IecStage, string> = {
  express_scheduled: "Scheduled with Express",
  iec_scheduled: "IEC interview scheduled",
  confirmed: "Confirmed",
  not_confirmed: "Not confirmed",
  hired: "Hired",
  not_selected: "Not selected",
  no_show: "No-show",
  withdrew: "Withdrew",
  start_confirmed: "Start confirmed",
};

export const IEC_STAGES: IecStage[] = [
  "express_scheduled",
  "iec_scheduled",
  "confirmed",
  "not_confirmed",
  "hired",
  "not_selected",
  "no_show",
  "withdrew",
  "start_confirmed",
];

export const IEC_MESSAGE_KEYS: IecMessageKey[] = [
  "expressConfirmation",
  "iecConfirmation",
  "reminder",
  "hireConfirmation",
  "startReminder",
  "startDayReminder",
];

const CONFIRMATIONS: IecConfirmationStatus[] = ["pending", "confirmed", "declined"];
const OUTCOMES: IecOutcome[] = ["pending", "hired", "not_selected", "no_show", "withdrew"];
const SEND_STATUSES: IecMessageSendStatus[] = ["not_sent", "sent", "failed"];
const MAX_ACTIVITY = 80;

export type Clock = {
  now: Date;
  id: () => string;
};

export function emptyMessages(): Record<IecMessageKey, IecMessageStatus> {
  return {
    expressConfirmation: { status: "not_sent", at: null },
    iecConfirmation: { status: "not_sent", at: null },
    reminder: { status: "not_sent", at: null },
    hireConfirmation: { status: "not_sent", at: null },
    startReminder: { status: "not_sent", at: null },
    startDayReminder: { status: "not_sent", at: null },
  };
}

export function defaultHireDetails(candidate?: Pick<IecCandidate, "payRate" | "iecContact">): IecHireDetails {
  return {
    startDate: "",
    startTime: IEC_DEFAULT_START_TIME,
    arriveBy: IEC_DEFAULT_ARRIVE_BY,
    hours: IEC_DEFAULT_HOURS,
    startContact: "",
    reportToLocation: IEC_SITE.startAddress,
    reportToContact: "",
    payRate: candidate?.payRate ?? "",
    shift: IEC_DEFAULT_HOURS,
    notes: "",
  };
}

export function createInitialIecState(now = new Date()): IecPipelineState {
  return {
    schemaVersion: 1,
    candidates: [],
    updatedAt: now.toISOString(),
  };
}

function text(value: unknown, label: string, max: number, required: boolean): string {
  if (typeof value !== "string") {
    if (!required) return "";
    throw new BoardError(`Enter a ${label.toLowerCase()}.`);
  }
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) {
    if (!required) return "";
    throw new BoardError(`Enter a ${label.toLowerCase()}.`);
  }
  if (trimmed.length > max) {
    throw new BoardError(`${label} needs to be ${max} characters or fewer.`);
  }
  return trimmed;
}

function optionalDate(value: unknown, label: string): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new BoardError(`Enter a valid ${label.toLowerCase()}.`);
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!isValidISODate(trimmed)) throw new BoardError(`Enter a valid ${label.toLowerCase()}.`);
  return trimmed;
}

function optionalTime(value: unknown, label: string): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new BoardError(`Enter a valid ${label.toLowerCase()}.`);
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) {
    throw new BoardError(`${label} needs to look like 9:30 AM.`);
  }
  return trimmed;
}

/** Tuesday, Thursday, or Friday on the calendar date, independent of timezone. */
export function isIecInterviewDay(isoDate: string): boolean {
  if (!isValidISODate(isoDate)) return false;
  const [year, month, day] = isoDate.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday === 2 || weekday === 4 || weekday === 5;
}

export function iecWeekdayName(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

export function upcomingIecInterviewDays(fromIsoDate: string, count = 12): string[] {
  const days: string[] = [];
  const [year, month, day] = fromIsoDate.split("-").map(Number);
  const cursor = new Date(Date.UTC(year, month - 1, day));
  while (days.length < count) {
    const iso = cursor.toISOString().slice(0, 10);
    if (isIecInterviewDay(iso)) days.push(iso);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

/**
 * Normalize a US mobile number to E.164.
 * Accepts 10 digits, 11 digits starting with 1, or a leading +.
 */
export function normalizeUsPhone(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new BoardError("Enter a mobile phone number.");
  }
  const digits = value.replace(/\D/g, "");
  let national = digits;
  if (digits.length === 11 && digits.startsWith("1")) national = digits.slice(1);
  if (national.length !== 10) {
    throw new BoardError("Enter a 10-digit US mobile number.");
  }
  if (national[0] === "0" || national[0] === "1" || national[3] === "0" || national[3] === "1") {
    throw new BoardError("Enter a valid US mobile number.");
  }
  return `+1${national}`;
}

export function formatUsPhone(e164: string): string {
  const digits = e164.replace(/\D/g, "");
  const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (national.length !== 10) return e164;
  return `(${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`;
}

function parseEmail(value: unknown): string {
  const email = text(value, "Email", 120, false).toLowerCase();
  if (!email) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new BoardError("Enter a valid email, or leave it blank.");
  }
  return email;
}

function parseOffice(value: unknown): OfficeId {
  if (value !== "tempe" && value !== "mesa") throw new BoardError("Choose Tempe or Mesa.");
  return value;
}

function parseIecDate(value: unknown, required: boolean): string | null {
  const date = optionalDate(value, "IEC interview date");
  if (!date) {
    if (required) throw new BoardError("Choose an IEC interview date.");
    return null;
  }
  if (!isIecInterviewDay(date)) {
    throw new BoardError("IEC only interviews on Tuesday, Thursday, and Friday.");
  }
  return date;
}

function pairInterview(
  date: string | null,
  time: string | null,
  dateLabel: string,
  timeLabel: string,
): { date: string | null; time: string | null } {
  if (date && !time) throw new BoardError(`Enter a ${timeLabel.toLowerCase()}.`);
  if (time && !date) throw new BoardError(`Enter a ${dateLabel.toLowerCase()}.`);
  return { date, time };
}

export function parseCandidateInput(body: unknown, recruiters: Recruiter[]): IecCandidateInput {
  if (!body || typeof body !== "object") throw new BoardError("Missing candidate details.");
  const raw = body as Record<string, unknown>;
  const recruiterId = text(raw.recruiterId, "Recruiter", 80, true);
  const recruiter = recruiters.find((person) => person.id === recruiterId);
  if (!recruiter) {
    throw new BoardError("Choose a recruiter from the list.");
  }
  const express = pairInterview(
    optionalDate(raw.expressInterviewDate, "Express interview date"),
    optionalTime(raw.expressInterviewTime, "Express interview time"),
    "Express interview date",
    "Express interview time",
  );
  const iecDate = parseIecDate(raw.iecInterviewDate, false);
  const iecTime = optionalTime(raw.iecInterviewTime, "IEC interview time");
  const iec = pairInterview(iecDate, iecTime, "IEC interview date", "IEC interview time");
  const rawPosition = text(raw.position, "Position", 80, false);
  const positionType =
    typeof raw.positionType === "string" && POSITION_TYPES.includes(raw.positionType as IecPositionType)
      ? (raw.positionType as IecPositionType)
      : inferPositionType(rawPosition);
  const position = positionType === "other" ? text(raw.position, "Position", 80, true) : positionLabel(positionType, rawPosition);
  const payRate = text(raw.payRate, "Pay", 80, false) || IEC_DEFAULT_PAY[positionType];
  const dressCode = text(raw.dressCode, "Dress code", 80, false) || IEC_DEFAULT_DRESS_CODE;
  const expressContact = text(raw.expressContact, "Express contact", 80, false) || recruiter.name;
  return {
    firstName: text(raw.firstName, "First name", 40, true),
    lastName: text(raw.lastName, "Last name", 40, true),
    phone: normalizeUsPhone(raw.phone),
    email: parseEmail(raw.email),
    office: parseOffice(raw.office),
    positionType,
    position,
    payRate,
    recruiterId,
    expressInterviewDate: express.date,
    expressInterviewTime: express.time,
    expressContact,
    iecInterviewDate: iec.date,
    iecInterviewTime: iec.time,
    iecContact: text(raw.iecContact, "IEC interview contact", 80, false),
    dressCode,
    notes: text(raw.notes, "Notes", 500, false),
  };
}

function parseHireDetails(value: unknown, required: boolean): IecHireDetails | null {
  if (value == null) {
    if (required) throw new BoardError("Add hire details for a hired candidate.");
    return null;
  }
  if (typeof value !== "object") throw new BoardError("Hire details are incomplete.");
  const raw = value as Record<string, unknown>;
  const startDate = optionalDate(raw.startDate, "Start date");
  const startTime = optionalTime(raw.startTime, "Start time") ?? (required ? IEC_DEFAULT_START_TIME : "");
  const startContact =
    text(raw.startContact, "Start-day contact", 80, false) || text(raw.reportToContact, "Report-to contact", 80, false);
  const hours = text(raw.hours, "Hours", 80, false) || text(raw.shift, "Shift", 80, false) || (required ? IEC_DEFAULT_HOURS : "");
  const details: IecHireDetails = {
    startDate: startDate ?? "",
    startTime: startTime || (required ? IEC_DEFAULT_START_TIME : ""),
    arriveBy: text(raw.arriveBy, "Arrive-by time", 40, false) || (required ? IEC_DEFAULT_ARRIVE_BY : ""),
    hours,
    startContact,
    reportToLocation: text(raw.reportToLocation, "Report-to location", 200, false) || IEC_SITE.startAddress,
    reportToContact: startContact,
    payRate: text(raw.payRate, "Pay rate", 80, false),
    shift: hours,
    notes: text(raw.notes, "Hire notes", 500, false),
  };
  const filled = Boolean(
    details.startDate ||
      details.startTime ||
      details.arriveBy ||
      details.hours ||
      details.startContact ||
      details.reportToLocation ||
      details.reportToContact ||
      details.payRate ||
      details.shift ||
      details.notes,
  );
  if (!filled) return required ? details : null;
  return details;
}

function asEnum<T extends string>(value: unknown, allowed: T[], label: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new BoardError(`Choose a valid ${label}.`);
  }
  return value as T;
}

export function parseCandidatePatch(body: unknown, recruiters: Recruiter[], current: IecCandidate): IecCandidatePatch {
  if (!body || typeof body !== "object") throw new BoardError("Missing candidate details.");
  const raw = body as Record<string, unknown>;
  const merged = {
    firstName: raw.firstName ?? current.firstName,
    lastName: raw.lastName ?? current.lastName,
    phone: raw.phone ?? current.phone,
    email: raw.email ?? current.email,
    office: raw.office ?? current.office,
    positionType: raw.positionType ?? current.positionType,
    position: raw.position ?? current.position,
    payRate: raw.payRate ?? current.payRate,
    recruiterId: raw.recruiterId ?? current.recruiterId,
    expressInterviewDate: raw.expressInterviewDate === undefined ? current.expressInterviewDate : raw.expressInterviewDate,
    expressInterviewTime: raw.expressInterviewTime === undefined ? current.expressInterviewTime : raw.expressInterviewTime,
    expressContact: raw.expressContact ?? current.expressContact,
    iecInterviewDate: raw.iecInterviewDate === undefined ? current.iecInterviewDate : raw.iecInterviewDate,
    iecInterviewTime: raw.iecInterviewTime === undefined ? current.iecInterviewTime : raw.iecInterviewTime,
    iecContact: raw.iecContact ?? current.iecContact,
    dressCode: raw.dressCode ?? current.dressCode,
    notes: raw.notes ?? current.notes,
  };
  const input = parseCandidateInput(merged, recruiters);
  const patch: IecCandidatePatch = { ...input };
  if (raw.confirmationStatus !== undefined) {
    patch.confirmationStatus = asEnum(raw.confirmationStatus, CONFIRMATIONS, "confirmation status");
  }
  if (raw.outcome !== undefined) {
    patch.outcome = asEnum(raw.outcome, OUTCOMES, "outcome");
  }
  const nextOutcome = patch.outcome ?? current.outcome;
  if (raw.hireDetails !== undefined) {
    patch.hireDetails = parseHireDetails(raw.hireDetails, nextOutcome === "hired");
  } else if (nextOutcome === "hired" && !current.hireDetails) {
    patch.hireDetails = parseHireDetails(defaultHireDetails({ payRate: patch.payRate ?? current.payRate, iecContact: current.iecContact }), true);
  } else if (nextOutcome !== "hired" && raw.outcome !== undefined) {
    patch.hireDetails = current.hireDetails;
  }
  return patch;
}

export function parseMessagePatch(body: unknown): IecMessagePatch {
  if (!body || typeof body !== "object") throw new BoardError("Missing message status.");
  const raw = body as Record<string, unknown>;
  const message = asEnum(raw.message, IEC_MESSAGE_KEYS, "message");
  const status = asEnum(raw.status, SEND_STATUSES, "message status");
  let at: string | null | undefined;
  if (raw.at === undefined) at = undefined;
  else if (raw.at === null || raw.at === "") at = null;
  else if (typeof raw.at === "string" && !Number.isNaN(Date.parse(raw.at))) at = new Date(raw.at).toISOString();
  else throw new BoardError("Enter a valid message timestamp.");
  return { message, status, at };
}

export function candidateStage(candidate: IecCandidate): IecStage {
  if (candidate.outcome === "hired" && candidate.hireDetails?.startDate) return "start_confirmed";
  if (candidate.outcome === "hired") return "hired";
  if (candidate.outcome === "not_selected") return "not_selected";
  if (candidate.outcome === "no_show") return "no_show";
  if (candidate.outcome === "withdrew") return "withdrew";
  if (candidate.confirmationStatus === "confirmed") return "confirmed";
  if (candidate.confirmationStatus === "declined") return "not_confirmed";
  if (candidate.iecInterviewDate) return "iec_scheduled";
  return "express_scheduled";
}

export function candidateName(candidate: Pick<IecCandidate, "firstName" | "lastName">): string {
  return `${candidate.firstName} ${candidate.lastName}`.trim();
}

export function filterCandidates(candidates: IecCandidate[], filters: IecListFilters): IecCandidate[] {
  return candidates.filter((candidate) => {
    if (filters.office && filters.office !== "all" && candidate.office !== filters.office) return false;
    if (filters.iecDate && candidate.iecInterviewDate !== filters.iecDate) return false;
    if (filters.stage && filters.stage !== "all" && candidateStage(candidate) !== filters.stage) return false;
    return true;
  });
}

export function matchesSearch(candidate: IecCandidate, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const digits = needle.replace(/\D/g, "");
  const haystack = `${candidate.firstName} ${candidate.lastName} ${candidate.phone} ${formatUsPhone(candidate.phone)}`.toLowerCase();
  if (haystack.includes(needle)) return true;
  if (digits && candidate.phone.replace(/\D/g, "").includes(digits)) return true;
  return false;
}

function pushActivity(candidate: IecCandidate, clock: Clock, summary: string): IecActivityList {
  const next = [...candidate.activity, { id: clock.id(), at: clock.now.toISOString(), summary }];
  return next.slice(-MAX_ACTIVITY);
}

type IecActivityList = IecCandidate["activity"];

function stamp(state: IecPipelineState, clock: Clock): IecPipelineState {
  return { ...state, updatedAt: clock.now.toISOString() };
}

export function createCandidate(
  state: IecPipelineState,
  input: IecCandidateInput,
  clock: Clock,
): { state: IecPipelineState; candidate: IecCandidate } {
  const now = clock.now.toISOString();
  const candidate: IecCandidate = {
    id: clock.id(),
    ...input,
    confirmationStatus: "pending",
    outcome: "pending",
    hireDetails: null,
    messages: emptyMessages(),
    activity: [{ id: clock.id(), at: now, summary: `Added ${candidateName(input)}.` }],
    createdAt: now,
    updatedAt: now,
  };
  return {
    candidate,
    state: stamp({ ...state, candidates: [...state.candidates, candidate] }, clock),
  };
}

function describePatch(before: IecCandidate, after: IecCandidate): string[] {
  const notes: string[] = [];
  if (candidateName(before) !== candidateName(after) || before.phone !== after.phone) {
    notes.push(`Updated ${candidateName(after)}.`);
  }
  if (before.confirmationStatus !== after.confirmationStatus) {
    notes.push(`Confirmation set to ${after.confirmationStatus}.`);
  }
  if (before.outcome !== after.outcome) {
    notes.push(`Outcome set to ${after.outcome.replace("_", " ")}.`);
  }
  if (before.iecInterviewDate !== after.iecInterviewDate || before.iecInterviewTime !== after.iecInterviewTime) {
    notes.push("IEC interview time updated.");
  }
  if (JSON.stringify(before.hireDetails) !== JSON.stringify(after.hireDetails)) {
    notes.push("Hire details updated.");
  }
  if (notes.length === 0) notes.push("Candidate details updated.");
  return notes;
}

export function updateCandidate(
  state: IecPipelineState,
  id: string,
  patch: IecCandidatePatch,
  clock: Clock,
): { state: IecPipelineState; candidate: IecCandidate } {
  const current = state.candidates.find((item) => item.id === id);
  if (!current) throw new BoardError("That candidate is not on the IEC list.", 404);
  const next: IecCandidate = {
    ...current,
    ...patch,
    hireDetails: patch.hireDetails === undefined ? current.hireDetails : patch.hireDetails,
    confirmationStatus: patch.confirmationStatus ?? current.confirmationStatus,
    outcome: patch.outcome ?? current.outcome,
    updatedAt: clock.now.toISOString(),
    activity: current.activity,
  };
  if (next.outcome !== "hired") {
    next.hireDetails = patch.outcome && patch.outcome !== "hired" ? current.hireDetails : next.hireDetails;
  }
  next.activity = [...current.activity];
  for (const summary of describePatch(current, next)) {
    next.activity = pushActivity(next, clock, summary);
  }
  return {
    candidate: next,
    state: stamp(
      { ...state, candidates: state.candidates.map((item) => (item.id === id ? next : item)) },
      clock,
    ),
  };
}

export function updateMessageStatus(
  state: IecPipelineState,
  id: string,
  patch: IecMessagePatch,
  clock: Clock,
): { state: IecPipelineState; candidate: IecCandidate } {
  const current = state.candidates.find((item) => item.id === id);
  if (!current) throw new BoardError("That candidate is not on the IEC list.", 404);
  const at =
    patch.status === "not_sent" ? null : patch.at === undefined ? clock.now.toISOString() : patch.at;
  const next: IecCandidate = {
    ...current,
    messages: {
      ...current.messages,
      [patch.message]: { status: patch.status, at },
    },
    updatedAt: clock.now.toISOString(),
    activity: pushActivity(
      current,
      clock,
      `${patch.message} marked ${patch.status.replace("_", " ")}.`,
    ),
  };
  return {
    candidate: next,
    state: stamp(
      { ...state, candidates: state.candidates.map((item) => (item.id === id ? next : item)) },
      clock,
    ),
  };
}

function normalizeHireDetails(value: unknown): IecHireDetails | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<IecHireDetails>;
  const startContact = typeof raw.startContact === "string" ? raw.startContact : typeof raw.reportToContact === "string" ? raw.reportToContact : "";
  const hours = typeof raw.hours === "string" && raw.hours ? raw.hours : typeof raw.shift === "string" ? raw.shift : "";
  return {
    startDate: typeof raw.startDate === "string" ? raw.startDate : "",
    startTime: typeof raw.startTime === "string" ? raw.startTime : "",
    arriveBy: typeof raw.arriveBy === "string" ? raw.arriveBy : "",
    hours,
    startContact,
    reportToLocation: typeof raw.reportToLocation === "string" ? raw.reportToLocation : "",
    reportToContact: typeof raw.reportToContact === "string" ? raw.reportToContact : startContact,
    payRate: typeof raw.payRate === "string" ? raw.payRate : "",
    shift: typeof raw.shift === "string" ? raw.shift : hours,
    notes: typeof raw.notes === "string" ? raw.notes : "",
  };
}

function asMessageStatus(value: unknown): IecMessageStatus {
  if (!value || typeof value !== "object") return { status: "not_sent", at: null };
  const raw = value as Record<string, unknown>;
  const status = SEND_STATUSES.includes(raw.status as IecMessageSendStatus)
    ? (raw.status as IecMessageSendStatus)
    : "not_sent";
  const at = typeof raw.at === "string" ? raw.at : null;
  return { status, at };
}

export function normalizeIecState(raw: unknown): IecPipelineState {
  if (!raw || typeof raw !== "object") return createInitialIecState();
  const value = raw as Partial<IecPipelineState>;
  const candidates = Array.isArray(value.candidates) ? value.candidates : [];
  return {
    schemaVersion: 1,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date().toISOString(),
    candidates: candidates.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Partial<IecCandidate>;
      if (typeof row.id !== "string" || typeof row.firstName !== "string" || typeof row.phone !== "string") return [];
      const messages = emptyMessages();
      if (row.messages && typeof row.messages === "object") {
        for (const key of IEC_MESSAGE_KEYS) {
          messages[key] = asMessageStatus((row.messages as Record<string, unknown>)[key]);
        }
      }
      return [
        {
          id: row.id,
          firstName: row.firstName,
          lastName: typeof row.lastName === "string" ? row.lastName : "",
          phone: row.phone,
          email: typeof row.email === "string" ? row.email : "",
          office: row.office === "mesa" ? "mesa" : "tempe",
          positionType: POSITION_TYPES.includes(row.positionType as IecPositionType)
            ? (row.positionType as IecPositionType)
            : inferPositionType(typeof row.position === "string" ? row.position : ""),
          position: typeof row.position === "string" ? row.position : "",
          payRate: typeof row.payRate === "string" ? row.payRate : "",
          recruiterId: typeof row.recruiterId === "string" ? row.recruiterId : "",
          expressInterviewDate: typeof row.expressInterviewDate === "string" ? row.expressInterviewDate : null,
          expressInterviewTime: typeof row.expressInterviewTime === "string" ? row.expressInterviewTime : null,
          expressContact: typeof row.expressContact === "string" ? row.expressContact : "",
          iecInterviewDate: typeof row.iecInterviewDate === "string" ? row.iecInterviewDate : null,
          iecInterviewTime: typeof row.iecInterviewTime === "string" ? row.iecInterviewTime : null,
          iecContact: typeof row.iecContact === "string" ? row.iecContact : "",
          dressCode: typeof row.dressCode === "string" && row.dressCode ? row.dressCode : IEC_DEFAULT_DRESS_CODE,
          notes: typeof row.notes === "string" ? row.notes : "",
          confirmationStatus: CONFIRMATIONS.includes(row.confirmationStatus as IecConfirmationStatus)
            ? (row.confirmationStatus as IecConfirmationStatus)
            : "pending",
          outcome: OUTCOMES.includes(row.outcome as IecOutcome) ? (row.outcome as IecOutcome) : "pending",
          hireDetails: normalizeHireDetails(row.hireDetails),
          messages,
          activity: Array.isArray(row.activity) ? row.activity : [],
          createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date().toISOString(),
          updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : new Date().toISOString(),
        } satisfies IecCandidate,
      ];
    }),
  };
}

export function parseListFilters(search: URLSearchParams): IecListFilters {
  const filters: IecListFilters = {};
  const stage = search.get("stage");
  if (stage) {
    if (stage !== "all" && !IEC_STAGES.includes(stage as IecStage)) {
      throw new BoardError("Choose a valid stage filter.");
    }
    filters.stage = stage as IecStage | "all";
  }
  const office = search.get("office");
  if (office) {
    if (office !== "all" && office !== "tempe" && office !== "mesa") {
      throw new BoardError("Choose Tempe or Mesa.");
    }
    filters.office = office;
  }
  const iecDate = search.get("iecDate");
  if (iecDate) {
    if (!isValidISODate(iecDate)) throw new BoardError("Enter a valid IEC interview date.");
    filters.iecDate = iecDate;
  }
  return filters;
}
