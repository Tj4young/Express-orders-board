import { BoardError } from "./board";
import { getClient } from "./clientConfig";
import { formatUsPhone, normalizeUsPhone, type Clock } from "./iec";
import type {
  PipelinePerson,
  PipelinePersonInput,
  PipelineReplyClass,
  PipelineState,
  PipelineStatus,
  PipelineTab,
  StopListState,
} from "./iecPipelineTypes";
import { isValidISODate } from "./time";
import type { OfficeId } from "./types";

const STATUSES: PipelineStatus[] = ["active", "not_interested", "unreachable", "do_not_text", "moved"];
const REPLY_CLASSES: PipelineReplyClass[] = ["interested", "not_interested", "stop", "other", ""];
const MAX_HISTORY = 80;

export function createInitialPipelineState(now = new Date()): PipelineState {
  return { schemaVersion: 1, people: [], queuedBulk: null, updatedAt: now.toISOString() };
}

export function createInitialStopList(now = new Date()): StopListState {
  return { schemaVersion: 1, phones: [], updatedAt: now.toISOString() };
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
  if (trimmed.length > max) throw new BoardError(`${label} needs to be ${max} characters or fewer.`);
  return trimmed;
}

function parseEmail(value: unknown): string {
  const email = text(value, "Email", 120, false).toLowerCase();
  if (!email) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BoardError("Enter a valid email, or leave it blank.");
  return email;
}

function parseOffice(value: unknown): OfficeId {
  if (value == null || value === "") return getClient("iec").office;
  if (value !== "tempe" && value !== "mesa") throw new BoardError("Choose Tempe or Mesa.");
  return value;
}

export function parsePipelineInput(body: unknown): PipelinePersonInput {
  if (!body || typeof body !== "object") throw new BoardError("Missing pipeline details.");
  const raw = body as Record<string, unknown>;
  const dateSpokenTo = text(raw.dateSpokenTo, "Date spoken to", 10, false);
  if (dateSpokenTo && !isValidISODate(dateSpokenTo)) throw new BoardError("Enter a valid date spoken to.");
  return {
    firstName: text(raw.firstName, "First name", 40, true),
    lastName: text(raw.lastName, "Last name", 40, false),
    phone: normalizeUsPhone(raw.phone),
    email: parseEmail(raw.email),
    office: parseOffice(raw.office),
    positionInterest: text(raw.positionInterest ?? raw.position, "Position interest", 80, false),
    source: text(raw.source, "Source", 80, false) || "staff",
    dateSpokenTo,
    notes: text(raw.notes, "Notes", 500, false),
  };
}

export function pipelineName(person: Pick<PipelinePerson, "firstName" | "lastName">): string {
  return `${person.firstName} ${person.lastName}`.trim();
}

export function matchesPipelineSearch(person: PipelinePerson, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const digits = needle.replace(/\D/g, "");
  const haystack = `${person.firstName} ${person.lastName} ${person.phone} ${formatUsPhone(person.phone)} ${person.email}`.toLowerCase();
  if (haystack.includes(needle)) return true;
  if (digits && person.phone.replace(/\D/g, "").includes(digits)) return true;
  return false;
}

export function pipelineTabOf(person: PipelinePerson): PipelineTab | "moved" | "other" {
  if (person.status === "moved") return "moved";
  if (person.status === "not_interested" || person.replyClass === "not_interested") return "not_interested";
  if (person.replyClass === "interested") return "interested";
  if (person.lastTextedAt && !person.lastReply && person.status === "active") return "no_reply";
  if (person.status === "active") return "active";
  return "other";
}

export function filterPipeline(
  people: PipelinePerson[],
  filters: { tab?: PipelineTab | "all"; query?: string; office?: OfficeId | "all" } = {},
): PipelinePerson[] {
  return people.filter((person) => {
    if (filters.office && filters.office !== "all" && person.office !== filters.office) return false;
    if (!matchesPipelineSearch(person, filters.query ?? "")) return false;
    if (!filters.tab || filters.tab === "all") return person.status !== "moved";
    return pipelineTabOf(person) === filters.tab;
  });
}

function stamp(state: PipelineState, clock: Clock): PipelineState {
  return { ...state, updatedAt: clock.now.toISOString() };
}

function pushHistory(person: PipelinePerson, clock: Clock, summary: string): PipelinePerson["history"] {
  return [...person.history, { id: clock.id(), at: clock.now.toISOString(), summary }].slice(-MAX_HISTORY);
}

export function upsertPipelinePerson(
  state: PipelineState,
  input: PipelinePersonInput,
  clock: Clock,
  extras: Partial<Pick<PipelinePerson, "source" | "status" | "doNotAutoText">> = {},
): { state: PipelineState; person: PipelinePerson; created: boolean } {
  const existing = state.people.find((person) => person.phone === input.phone);
  const now = clock.now.toISOString();
  if (existing) {
    const next: PipelinePerson = {
      ...existing,
      firstName: input.firstName || existing.firstName,
      lastName: input.lastName || existing.lastName,
      email: input.email || existing.email,
      office: input.office || existing.office,
      positionInterest: input.positionInterest || existing.positionInterest,
      source: extras.source || input.source || existing.source,
      dateSpokenTo: input.dateSpokenTo || existing.dateSpokenTo,
      notes: input.notes || existing.notes,
      doNotAutoText: extras.doNotAutoText ?? existing.doNotAutoText,
      updatedAt: now,
      history: pushHistory(existing, clock, "Pipeline record updated."),
    };
    return {
      created: false,
      person: next,
      state: stamp({ ...state, people: state.people.map((person) => (person.id === existing.id ? next : person)) }, clock),
    };
  }
  const person: PipelinePerson = {
    id: clock.id(),
    ...input,
    source: extras.source || input.source,
    doNotAutoText: extras.doNotAutoText === true,
    status: extras.status ?? "active",
    linkedCandidateId: null,
    lastTextedAt: null,
    lastReply: "",
    replyClass: "",
    history: [{ id: clock.id(), at: now, summary: `Added ${pipelineName(input)} to the pipeline.` }],
    textLog: [],
    createdAt: now,
    updatedAt: now,
  };
  return { created: true, person, state: stamp({ ...state, people: [...state.people, person] }, clock) };
}

export function updatePipelinePerson(
  state: PipelineState,
  id: string,
  patch: Partial<PipelinePersonInput> & { status?: PipelineStatus },
  clock: Clock,
): { state: PipelineState; person: PipelinePerson } {
  const current = state.people.find((person) => person.id === id);
  if (!current) throw new BoardError("That person is not on the pipeline.", 404);
  const next: PipelinePerson = {
    ...current,
    firstName: patch.firstName ?? current.firstName,
    lastName: patch.lastName ?? current.lastName,
    phone: patch.phone ? normalizeUsPhone(patch.phone) : current.phone,
    email: patch.email ?? current.email,
    office: patch.office ?? current.office,
    positionInterest: patch.positionInterest ?? current.positionInterest,
    source: patch.source ?? current.source,
    dateSpokenTo: patch.dateSpokenTo ?? current.dateSpokenTo,
    notes: patch.notes ?? current.notes,
    status: patch.status && STATUSES.includes(patch.status) ? patch.status : current.status,
    updatedAt: clock.now.toISOString(),
    history: pushHistory(current, clock, "Pipeline details updated."),
  };
  return {
    person: next,
    state: stamp({ ...state, people: state.people.map((person) => (person.id === id ? next : person)) }, clock),
  };
}

export function markPipelineMoved(
  state: PipelineState,
  id: string,
  candidateId: string,
  clock: Clock,
): { state: PipelineState; person: PipelinePerson } {
  const current = state.people.find((person) => person.id === id);
  if (!current) throw new BoardError("That person is not on the pipeline.", 404);
  const next: PipelinePerson = {
    ...current,
    status: "moved",
    linkedCandidateId: candidateId,
    updatedAt: clock.now.toISOString(),
    history: pushHistory(current, clock, "Moved to the interview tracker."),
  };
  return {
    person: next,
    state: stamp({ ...state, people: state.people.map((person) => (person.id === id ? next : person)) }, clock),
  };
}

export function recordPipelineText(
  state: PipelineState,
  id: string,
  log: { body: string; status: PipelinePerson["textLog"][number]["status"]; reason: string; whippyMessageId?: string | null },
  clock: Clock,
): PipelineState {
  const current = state.people.find((person) => person.id === id);
  if (!current) return state;
  const at = clock.now.toISOString();
  const next: PipelinePerson = {
    ...current,
    lastTextedAt: log.status === "sent" ? at : current.lastTextedAt,
    textLog: [
      ...current.textLog,
      { id: clock.id(), at, body: log.body, status: log.status, reason: log.reason, whippyMessageId: log.whippyMessageId ?? null },
    ].slice(-40),
    history: pushHistory(current, clock, `Text ${log.status}${log.reason ? `: ${log.reason}` : ""}.`),
    updatedAt: at,
  };
  return stamp({ ...state, people: state.people.map((person) => (person.id === id ? next : person)) }, clock);
}

export function applyPipelineReply(
  state: PipelineState,
  phone: string,
  textValue: string,
  replyClass: PipelineReplyClass,
  clock: Clock,
): { state: PipelineState; person: PipelinePerson | null } {
  const current = state.people.find((person) => person.phone === phone);
  if (!current) return { state, person: null };
  let status = current.status;
  if (replyClass === "stop") status = "do_not_text";
  else if (replyClass === "not_interested") status = "not_interested";
  else if (replyClass === "interested" && current.status === "active") status = "active";
  const next: PipelinePerson = {
    ...current,
    lastReply: textValue.trim().slice(0, 500),
    replyClass,
    status,
    updatedAt: clock.now.toISOString(),
    history: pushHistory(current, clock, `Reply classified as ${replyClass || "other"}.`),
  };
  return {
    person: next,
    state: stamp({ ...state, people: state.people.map((person) => (person.id === current.id ? next : person)) }, clock),
  };
}

export function normalizePipelineState(raw: unknown): PipelineState {
  if (!raw || typeof raw !== "object") return createInitialPipelineState();
  const value = raw as Partial<PipelineState>;
  const people = Array.isArray(value.people) ? value.people : [];
  return {
    schemaVersion: 1,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date().toISOString(),
    queuedBulk:
      value.queuedBulk && typeof value.queuedBulk === "object" && typeof value.queuedBulk.body === "string"
        ? {
            id: typeof value.queuedBulk.id === "string" ? value.queuedBulk.id : "queued",
            body: value.queuedBulk.body,
            recipientIds: Array.isArray(value.queuedBulk.recipientIds) ? value.queuedBulk.recipientIds.filter((id) => typeof id === "string") : [],
            createdAt: typeof value.queuedBulk.createdAt === "string" ? value.queuedBulk.createdAt : new Date().toISOString(),
          }
        : null,
    people: people.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Partial<PipelinePerson>;
      if (typeof row.id !== "string" || typeof row.firstName !== "string" || typeof row.phone !== "string") return [];
      return [
        {
          id: row.id,
          firstName: row.firstName,
          lastName: typeof row.lastName === "string" ? row.lastName : "",
          phone: row.phone,
          email: typeof row.email === "string" ? row.email : "",
          office: row.office === "tempe" ? "tempe" : "mesa",
          positionInterest: typeof row.positionInterest === "string" ? row.positionInterest : "",
          source: typeof row.source === "string" ? row.source : "staff",
          dateSpokenTo: typeof row.dateSpokenTo === "string" ? row.dateSpokenTo : "",
          notes: typeof row.notes === "string" ? row.notes : "",
          doNotAutoText: row.doNotAutoText === true,
          status: STATUSES.includes(row.status as PipelineStatus) ? (row.status as PipelineStatus) : "active",
          linkedCandidateId: typeof row.linkedCandidateId === "string" ? row.linkedCandidateId : null,
          lastTextedAt: typeof row.lastTextedAt === "string" ? row.lastTextedAt : null,
          lastReply: typeof row.lastReply === "string" ? row.lastReply : "",
          replyClass: REPLY_CLASSES.includes(row.replyClass as PipelineReplyClass) ? (row.replyClass as PipelineReplyClass) : "",
          history: Array.isArray(row.history) ? row.history : [],
          textLog: Array.isArray(row.textLog) ? row.textLog : [],
          createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date().toISOString(),
          updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : new Date().toISOString(),
        } satisfies PipelinePerson,
      ];
    }),
  };
}

export function normalizeStopList(raw: unknown): StopListState {
  if (!raw || typeof raw !== "object") return createInitialStopList();
  const value = raw as Partial<StopListState>;
  const phones = Array.isArray(value.phones) ? value.phones.filter((phone) => typeof phone === "string") : [];
  return {
    schemaVersion: 1,
    phones: [...new Set(phones)],
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date().toISOString(),
  };
}

export function addStopPhone(state: StopListState, phone: string, now = new Date()): StopListState {
  if (state.phones.includes(phone)) return state;
  return { ...state, phones: [...state.phones, phone], updatedAt: now.toISOString() };
}

export function phoneOnStopList(state: StopListState, phone: string): boolean {
  const digits = phone.replace(/\D/g, "").slice(-10);
  return state.phones.some((item) => item.replace(/\D/g, "").slice(-10) === digits);
}
