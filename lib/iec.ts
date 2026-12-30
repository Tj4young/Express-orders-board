import { BoardError } from "./board";
import { clientInterviewDayError, getClient, isClientInterviewDay } from "./clientConfig";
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
import { addDays, formatPhoenixISODate, isValidISODate } from "./time";
import type { OfficeId, Recruiter } from "./types";
import type {
  IecCandidate,
  IecCandidateInput,
  IecCandidatePatch,
  IecConfirmationStatus,
  IecHireDetails,
  IecCandidateSource,
  IecListFilters,
  IecListPage,
  IecListWindow,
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
  "reminderMorning",
  "hireConfirmation",
  "startReminder",
  "startDayReminder",
  "notSelected",
  "interviewNoShow",
];

export const IEC_MANUAL_MESSAGE_KEYS: IecMessageKey[] = ["notSelected", "interviewNoShow"];

const CONFIRMATIONS: IecConfirmationStatus[] = ["pending", "confirmed", "declined"];
const OUTCOMES: IecOutcome[] = ["pending", "hired", "not_selected", "no_show", "withdrew"];
const SEND_STATUSES: IecMessageSendStatus[] = ["not_sent", "queued", "sent", "failed", "skipped"];
const SOURCES: IecCandidateSource[] = ["staff", "import", "pipeline"];
const DEFAULT_PAGE_SIZE = 40;
const MAX_ACTIVITY = 80;

export type Clock = {
  now: Date;
  id: () => string;
};

export function emptyMessageStatus(): IecMessageStatus {
  return { status: "not_sent", at: null, whippyMessageId: null, needsResend: false, error: null };
}

export function emptyMessages(): Record<IecMessageKey, IecMessageStatus> {
  return {
    expressConfirmation: emptyMessageStatus(),
    iecConfirmation: emptyMessageStatus(),
    reminder: emptyMessageStatus(),
    reminderMorning: emptyMessageStatus(),
    hireConfirmation: emptyMessageStatus(),
    startReminder: emptyMessageStatus(),
    startDayReminder: emptyMessageStatus(),
    notSelected: emptyMessageStatus(),
    interviewNoShow: emptyMessageStatus(),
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

/** Client interview days on the calendar date, independent of timezone. IEC is Tuesday, Thursday, or Friday. */
export function isIecInterviewDay(isoDate: string): boolean {
  if (!isValidISODate(isoDate)) return false;
  return isClientInterviewDay(isoDate, getClient("iec"));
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

function parseIecDate(value: unknown, required: boolean, skipDayCheck = false): string | null {
  const date = optionalDate(value, "IEC interview date");
  if (!date) {
    if (required) throw new BoardError("Choose an IEC interview date.");
    return null;
  }
  if (!skipDayCheck && !isIecInterviewDay(date)) {
    throw new BoardError(clientInterviewDayError());
  }
  return date;
}

export type CandidateParseOptions = {
  skipInterviewDayCheck?: boolean;
  allowBlankLastName?: boolean;
  allowBlankPosition?: boolean;
};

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

export function parseCandidateInput(
  body: unknown,
  recruiters: Recruiter[],
  options: CandidateParseOptions = {},
): IecCandidateInput {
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
  const iecDate = parseIecDate(raw.iecInterviewDate, false, options.skipInterviewDayCheck === true);
  const iecTime = optionalTime(raw.iecInterviewTime, "IEC interview time");
  const iec = pairInterview(iecDate, iecTime, "IEC interview date", "IEC interview time");
  const rawPosition = text(raw.position, "Position", 80, false);
  const positionType =
    typeof raw.positionType === "string" && POSITION_TYPES.includes(raw.positionType as IecPositionType)
      ? (raw.positionType as IecPositionType)
      : inferPositionType(rawPosition);
  const position =
    positionType === "other"
      ? text(raw.position, "Position", 80, options.allowBlankPosition !== true)
      : positionLabel(positionType, rawPosition);
  const payRate = text(raw.payRate, "Pay", 80, false) || IEC_DEFAULT_PAY[positionType];
  const dressCode = text(raw.dressCode, "Dress code", 80, false) || IEC_DEFAULT_DRESS_CODE;
  const expressContact = text(raw.expressContact, "Express contact", 80, false) || recruiter.name;
  return {
    firstName: text(raw.firstName, "First name", 40, true),
    lastName: text(raw.lastName, "Last name", 40, false),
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
  const input = parseCandidateInput(merged, recruiters, {
    skipInterviewDayCheck: current.source === "import" || current.doNotAutoText,
    allowBlankPosition: current.source === "import" || !current.position,
  });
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
  if (candidate.outcome === "hired" && (candidate.startConfirmed || candidate.hireDetails?.startDate)) return "start_confirmed";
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
  if (!/[a-z]/i.test(needle) && digits && candidate.phone.replace(/\D/g, "").includes(digits)) return true;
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
    lastReplyText: "",
    lastReplyAt: null,
    startConfirmed: false,
    hiredAt: null,
    lastAutomatedAt: null,
    activity: [{ id: clock.id(), at: now, summary: `Added ${candidateName(input)}.` }],
    createdAt: now,
    updatedAt: now,
    source: "staff",
    doNotAutoText: false,
    doNotText: false,
    priorSubmitAcknowledgedAt: null,
    priorSubmitSummary: "",
    onboarding: "",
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
    if (after.messages.iecConfirmation.status === "sent") {
      after.messages = {
        ...after.messages,
        iecConfirmation: { ...after.messages.iecConfirmation, needsResend: true },
      };
      notes.push("IEC interview changed after the confirmation text. Resend if the candidate should get the new time.");
    }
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
    startConfirmed: current.startConfirmed,
    hiredAt: current.hiredAt,
    updatedAt: clock.now.toISOString(),
    activity: current.activity,
    messages: { ...current.messages },
  };
  if (next.outcome === "hired" && current.outcome !== "hired") next.hiredAt = clock.now.toISOString();
  if (next.outcome !== "hired") {
    next.startConfirmed = false;
  }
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

export function recordMessageSend(
  state: IecPipelineState,
  id: string,
  message: IecMessageKey,
  result: { status: IecMessageSendStatus; whippyMessageId?: string | null; error?: string | null; automated?: boolean },
  clock: Clock,
): { state: IecPipelineState; candidate: IecCandidate } {
  const current = state.candidates.find((item) => item.id === id);
  if (!current) throw new BoardError("That candidate is not on the IEC list.", 404);
  const at = result.status === "not_sent" || result.status === "queued" ? current.messages[message].at : clock.now.toISOString();
  const next: IecCandidate = {
    ...current,
    messages: {
      ...current.messages,
      [message]: {
        status: result.status,
        at: result.status === "queued" ? clock.now.toISOString() : at,
        whippyMessageId: result.whippyMessageId ?? null,
        needsResend: false,
        error: result.error ?? null,
      },
    },
    lastAutomatedAt: result.automated && result.status === "sent" ? clock.now.toISOString() : current.lastAutomatedAt,
    updatedAt: clock.now.toISOString(),
    activity: pushActivity(current, clock, `${message} ${result.status.replace("_", " ")}.`),
  };
  return {
    candidate: next,
    state: stamp(
      { ...state, candidates: state.candidates.map((item) => (item.id === id ? next : item)) },
      clock,
    ),
  };
}

export function applyInboundReply(
  state: IecPipelineState,
  phone: string,
  text: string,
  intent: "yes" | "no" | "other",
  stage: "interview" | "hire" | null,
  clock: Clock,
): { state: IecPipelineState; candidate: IecCandidate | null } {
  const current = state.candidates.find((item) => item.phone === phone);
  if (!current) return { state, candidate: null };
  const next: IecCandidate = {
    ...current,
    lastReplyText: text.trim().slice(0, 500),
    lastReplyAt: clock.now.toISOString(),
    updatedAt: clock.now.toISOString(),
    activity: current.activity,
  };
  if (intent === "yes" && stage === "hire") {
    next.startConfirmed = true;
    next.activity = pushActivity(next, clock, "Candidate replied YES. Start confirmed.");
  } else if (intent === "yes") {
    next.confirmationStatus = "confirmed";
    next.activity = pushActivity(next, clock, "Candidate replied YES. Marked confirmed.");
  } else if (intent === "no") {
    next.confirmationStatus = "declined";
    next.activity = pushActivity(next, clock, "Candidate replied NO. Marked declined.");
  } else {
    next.activity = pushActivity(next, clock, `Replied: ${next.lastReplyText}`);
  }
  return {
    candidate: next,
    state: stamp(
      { ...state, candidates: state.candidates.map((item) => (item.id === current.id ? next : item)) },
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
      [patch.message]: {
        ...current.messages[patch.message],
        status: patch.status,
        at,
        needsResend: patch.status === "sent" ? false : current.messages[patch.message].needsResend,
        error: patch.status === "failed" ? current.messages[patch.message].error : null,
      },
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
  if (!value || typeof value !== "object") return emptyMessageStatus();
  const raw = value as Record<string, unknown>;
  const status = SEND_STATUSES.includes(raw.status as IecMessageSendStatus)
    ? (raw.status as IecMessageSendStatus)
    : "not_sent";
  const at = typeof raw.at === "string" ? raw.at : null;
  return {
    status,
    at,
    whippyMessageId: typeof raw.whippyMessageId === "string" ? raw.whippyMessageId : null,
    needsResend: raw.needsResend === true,
    error: typeof raw.error === "string" ? raw.error : null,
  };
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
          lastReplyText: typeof row.lastReplyText === "string" ? row.lastReplyText : "",
          lastReplyAt: typeof row.lastReplyAt === "string" ? row.lastReplyAt : null,
          startConfirmed: row.startConfirmed === true,
          hiredAt: typeof row.hiredAt === "string" ? row.hiredAt : null,
          lastAutomatedAt: typeof row.lastAutomatedAt === "string" ? row.lastAutomatedAt : null,
          activity: Array.isArray(row.activity) ? row.activity : [],
          createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date().toISOString(),
          updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : new Date().toISOString(),
          source: SOURCES.includes(row.source as IecCandidateSource) ? (row.source as IecCandidateSource) : "staff",
          doNotAutoText: row.doNotAutoText === true,
          doNotText: row.doNotText === true,
          priorSubmitAcknowledgedAt: typeof row.priorSubmitAcknowledgedAt === "string" ? row.priorSubmitAcknowledgedAt : null,
          priorSubmitSummary: typeof row.priorSubmitSummary === "string" ? row.priorSubmitSummary : "",
          onboarding: typeof row.onboarding === "string" ? row.onboarding : "",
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
  const window = search.get("window");
  if (window) {
    if (window !== "recent" && window !== "past" && window !== "all" && window !== "upcoming" && window !== "history") {
      throw new BoardError("Choose upcoming, history, recent, past, or all.");
    }
    filters.window = window;
  }
  const query = search.get("q") ?? search.get("query");
  if (query) filters.query = query;
  const page = search.get("page");
  if (page) {
    const parsed = Number(page);
    if (!Number.isInteger(parsed) || parsed < 1) throw new BoardError("Enter a valid page.");
    filters.page = parsed;
  }
  const pageSize = search.get("pageSize");
  if (pageSize) {
    const parsed = Number(pageSize);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) throw new BoardError("Enter a valid page size.");
    filters.pageSize = parsed;
  }
  return filters;
}

export function isUpcomingIecClass(candidate: IecCandidate, today: string): boolean {
  return Boolean(candidate.iecInterviewDate && candidate.iecInterviewDate >= today);
}

export function isHistoryIecInterview(candidate: IecCandidate, today: string): boolean {
  return !candidate.iecInterviewDate || candidate.iecInterviewDate < today;
}

function compareUpcomingClass(a: IecCandidate, b: IecCandidate): number {
  const date = (a.iecInterviewDate ?? "").localeCompare(b.iecInterviewDate ?? "");
  if (date !== 0) return date;
  const time = (a.iecInterviewTime ?? "99:99").localeCompare(b.iecInterviewTime ?? "99:99");
  if (time !== 0) return time;
  return candidateName(a).localeCompare(candidateName(b));
}

function compareHistoryInterview(a: IecCandidate, b: IecCandidate): number {
  const aDate = a.iecInterviewDate ?? "";
  const bDate = b.iecInterviewDate ?? "";
  if (!aDate && bDate) return 1;
  if (aDate && !bDate) return -1;
  const date = bDate.localeCompare(aDate);
  if (date !== 0) return date;
  const time = (b.iecInterviewTime ?? "").localeCompare(a.iecInterviewTime ?? "");
  if (time !== 0) return time;
  return candidateName(a).localeCompare(candidateName(b));
}

export function historyInterviewDates(candidates: IecCandidate[], today: string): string[] {
  return [...new Set(candidates.filter((candidate) => isHistoryIecInterview(candidate, today) && candidate.iecInterviewDate).map((candidate) => candidate.iecInterviewDate as string))].sort(
    (a, b) => b.localeCompare(a),
  );
}

export function candidateTouchesRecentWindow(candidate: IecCandidate, today: string): boolean {
  const cutoff = addDays(today, -30);
  const dates = [
    candidate.iecInterviewDate,
    candidate.expressInterviewDate,
    candidate.hireDetails?.startDate || null,
  ];
  if (dates.every((day) => !day) && candidate.createdAt.slice(0, 10) >= cutoff) return true;
  if (candidate.iecInterviewDate && candidate.iecInterviewDate >= today && candidate.outcome === "pending") return true;
  if (candidate.hireDetails?.startDate && candidate.hireDetails.startDate >= today) return true;
  return dates.some((day) => Boolean(day && day >= cutoff));
}

export function filterCandidatesWindow(
  candidates: IecCandidate[],
  window: IecListWindow,
  today: string,
): IecCandidate[] {
  if (window === "all") return candidates;
  if (window === "past") return candidates.filter((candidate) => !candidateTouchesRecentWindow(candidate, today));
  return candidates.filter((candidate) => candidateTouchesRecentWindow(candidate, today));
}

export function paginateCandidates(
  candidates: IecCandidate[],
  filters: IecListFilters,
  today: string,
): IecListPage {
  const window = filters.window ?? "all";
  const officeFiltered = filterCandidates(candidates, { office: filters.office, stage: "all" });
  const searched = officeFiltered.filter((candidate) => matchesSearch(candidate, filters.query ?? ""));
  const pageSize = filters.pageSize ?? DEFAULT_PAGE_SIZE;
  const page = filters.page ?? 1;
  const start = (page - 1) * pageSize;

  if (window === "upcoming") {
    const upcoming = searched
      .filter((candidate) => isUpcomingIecClass(candidate, today))
      .filter((candidate) => filterCandidates([candidate], filters).length > 0)
      .sort(compareUpcomingClass);
    return {
      candidates: upcoming,
      total: upcoming.length,
      page: 1,
      pageSize: upcoming.length || pageSize,
      window,
      statsCandidates: [],
      upcoming,
    };
  }

  if (window === "history") {
    const history = searched.filter((candidate) => isHistoryIecInterview(candidate, today));
    const filtered = filterCandidates(history, filters).sort(compareHistoryInterview);
    return {
      candidates: filtered.slice(start, start + pageSize),
      total: filtered.length,
      page,
      pageSize,
      window,
      statsCandidates: [],
      upcoming: [],
      dates: historyInterviewDates(officeFiltered, today),
    };
  }

  const windowed = filterCandidatesWindow(searched, window, today);
  const filtered = filterCandidates(windowed, filters);
  const upcoming = candidates.filter((candidate) => {
    if (!candidate.iecInterviewDate || candidate.iecInterviewDate < today) return false;
    if (candidate.outcome !== "pending") return false;
    if (candidate.confirmationStatus === "declined") return false;
    if (filters.office && filters.office !== "all" && candidate.office !== filters.office) return false;
    return matchesSearch(candidate, filters.query ?? "");
  });
  return {
    candidates: filtered.slice(start, start + pageSize),
    total: filtered.length,
    page,
    pageSize,
    window,
    statsCandidates: filterCandidates(candidates, { office: filters.office, stage: "all" }),
    upcoming,
  };
}

export function skippedMessages(now: string): Record<IecMessageKey, IecMessageStatus> {
  const messages = emptyMessages();
  for (const key of IEC_MESSAGE_KEYS) {
    messages[key] = { status: "skipped", at: now, whippyMessageId: null, needsResend: false, error: null };
  }
  return messages;
}

export function todayPhoenix(now = new Date()): string {
  return formatPhoenixISODate(now);
}
