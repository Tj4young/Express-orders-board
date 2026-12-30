import { BoardError } from "./board";
import { normalizeUsPhone } from "./iec";
import { parseOfficeId, type Clock } from "./schedule";
import {
  INQUIRY_SOURCES,
  INQUIRY_STATUSES,
  type InquiryNote,
  type InquirySource,
  type InquiryStatus,
  type OfficeInquiryState,
  type SchedulerInquiry,
} from "./scheduleTypes";
import { formatPrettyDateTime } from "./time";
import type { OfficeId } from "./types";

export function inquiryRedisKey(office: OfficeId): string {
  return `express-scheduler-inquiries:v1:${office}`;
}

export function inquiryLockKey(office: OfficeId): string {
  return `express-scheduler-inquiries:lock:${office}`;
}

export function createInitialInquiryState(office: OfficeId, now = new Date()): OfficeInquiryState {
  return { schemaVersion: 1, office, inquiries: [], updatedAt: now.toISOString() };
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

export function parseInquirySource(value: unknown): InquirySource {
  if (typeof value !== "string") throw new BoardError("Choose a source.");
  const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const aliases: Record<string, InquirySource> = {
    ziprecruiter: "ziprecruiter",
    zip: "ziprecruiter",
    matched_list: "matched_list",
    matches: "matched_list",
    matched: "matched_list",
    online_app: "online_app",
    online: "online_app",
    text_reply: "text_reply",
    text: "text_reply",
    reply: "text_reply",
  };
  const source = aliases[normalized];
  if (!source || !INQUIRY_SOURCES.includes(source)) {
    throw new BoardError("Source must be ZipRecruiter, matched list, online app, or text reply.");
  }
  return source;
}

function parseRepliedAt(value: unknown, fallback: Date): string {
  if (value == null || value === "") return fallback.toISOString();
  if (typeof value !== "string") throw new BoardError("Enter a valid reply time.");
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new BoardError("Enter a valid reply time.");
  return parsed.toISOString();
}

export type InquiryInput = {
  office: OfficeId;
  firstName: string;
  lastName: string;
  phone: string;
  source: InquirySource;
  jobTitle: string;
  orderId: string;
  replyText: string;
  repliedAt: string;
};

export function parseInquiryInput(body: unknown, now = new Date()): InquiryInput {
  if (!body || typeof body !== "object") throw new BoardError("Missing inquiry details.");
  const raw = body as Record<string, unknown>;
  return {
    office: parseOfficeId(raw.office),
    firstName: text(raw.firstName ?? raw.first_name, "First name", 40, true),
    lastName: text(raw.lastName ?? raw.last_name, "Last name", 40, false),
    phone: normalizeUsPhone(raw.phone),
    source: parseInquirySource(raw.source),
    jobTitle: text(raw.jobTitle ?? raw.job_title ?? raw.job, "Job title", 120, false),
    orderId: text(raw.orderId ?? raw.order_id, "Order id", 80, false),
    replyText: text(raw.replyText ?? raw.reply_text ?? raw.reply, "Reply text", 500, false),
    repliedAt: parseRepliedAt(raw.repliedAt ?? raw.replied_at, now),
  };
}

export function inquiryName(inquiry: Pick<SchedulerInquiry, "firstName" | "lastName">): string {
  return `${inquiry.firstName} ${inquiry.lastName}`.trim();
}

function stamp(state: OfficeInquiryState, clock: Clock): OfficeInquiryState {
  return { ...state, updatedAt: clock.now.toISOString() };
}

export function upsertInquiry(
  state: OfficeInquiryState,
  input: InquiryInput,
  clock: Clock,
): { state: OfficeInquiryState; inquiry: SchedulerInquiry; created: boolean } {
  if (input.office !== state.office) throw new BoardError("That inquiry belongs to the other office.", 409);
  const existing = state.inquiries.find((inquiry) => inquiry.phone === input.phone);
  const now = clock.now.toISOString();
  const reply = input.replyText ? { text: input.replyText, at: input.repliedAt } : null;
  if (existing) {
    const inquiry: SchedulerInquiry = {
      ...existing,
      firstName: input.firstName || existing.firstName,
      lastName: input.lastName || existing.lastName,
      source: input.source || existing.source,
      jobTitle: input.jobTitle || existing.jobTitle,
      orderId: input.orderId || existing.orderId,
      replyText: input.replyText || existing.replyText,
      repliedAt: input.replyText ? input.repliedAt : existing.repliedAt,
      replies: reply ? [...existing.replies, reply].slice(-20) : existing.replies,
      status: existing.status === "booked" ? "booked" : "open",
      updatedAt: now,
    };
    return {
      created: false,
      inquiry,
      state: stamp(
        { ...state, inquiries: state.inquiries.map((item) => (item.id === existing.id ? inquiry : item)) },
        clock,
      ),
    };
  }
  const inquiry: SchedulerInquiry = {
    id: clock.id(),
    office: state.office,
    firstName: input.firstName,
    lastName: input.lastName,
    phone: input.phone,
    source: input.source,
    jobTitle: input.jobTitle,
    orderId: input.orderId,
    replyText: input.replyText,
    repliedAt: input.repliedAt,
    replies: reply ? [reply] : [],
    notes: [],
    status: "open",
    bookingId: null,
    lastTextedAt: null,
    lastOutboundText: null,
    lastTextedBy: null,
    doNotText: false,
    createdAt: now,
    updatedAt: now,
  };
  return {
    created: true,
    inquiry,
    state: stamp({ ...state, inquiries: [...state.inquiries, inquiry] }, clock),
  };
}

function findInquiry(state: OfficeInquiryState, id: string): SchedulerInquiry {
  const inquiry = state.inquiries.find((item) => item.id === id);
  if (!inquiry) throw new BoardError("That inquiry is not on this office's list.", 404);
  if (inquiry.office !== state.office) throw new BoardError("That inquiry belongs to the other office.", 409);
  return inquiry;
}

export function addInquiryNote(
  state: OfficeInquiryState,
  id: string,
  note: { author: string; text: string },
  clock: Clock,
): { state: OfficeInquiryState; inquiry: SchedulerInquiry } {
  const current = findInquiry(state, id);
  const author = text(note.author, "Name", 40, true);
  const body = text(note.text, "Note", 240, true);
  const entry: InquiryNote = { id: clock.id(), author, text: body, at: clock.now.toISOString() };
  const inquiry: SchedulerInquiry = {
    ...current,
    notes: [...current.notes, entry].slice(-40),
    updatedAt: clock.now.toISOString(),
  };
  return {
    inquiry,
    state: stamp(
      { ...state, inquiries: state.inquiries.map((item) => (item.id === id ? inquiry : item)) },
      clock,
    ),
  };
}

export function setInquiryStatus(
  state: OfficeInquiryState,
  id: string,
  status: InquiryStatus,
  clock: Clock,
  extras: { bookingId?: string | null } = {},
): { state: OfficeInquiryState; inquiry: SchedulerInquiry } {
  if (!INQUIRY_STATUSES.includes(status)) throw new BoardError("Choose a valid inquiry status.");
  const current = findInquiry(state, id);
  const inquiry: SchedulerInquiry = {
    ...current,
    status,
    bookingId: extras.bookingId === undefined ? current.bookingId : extras.bookingId,
    updatedAt: clock.now.toISOString(),
  };
  return {
    inquiry,
    state: stamp(
      { ...state, inquiries: state.inquiries.map((item) => (item.id === id ? inquiry : item)) },
      clock,
    ),
  };
}

export function recordInquiryText(
  state: OfficeInquiryState,
  id: string,
  entry: { body: string; senderName: string },
  clock: Clock,
): { state: OfficeInquiryState; inquiry: SchedulerInquiry } {
  const current = findInquiry(state, id);
  const inquiry: SchedulerInquiry = {
    ...current,
    lastTextedAt: clock.now.toISOString(),
    lastOutboundText: entry.body,
    lastTextedBy: entry.senderName,
    updatedAt: clock.now.toISOString(),
  };
  return {
    inquiry,
    state: stamp(
      { ...state, inquiries: state.inquiries.map((item) => (item.id === id ? inquiry : item)) },
      clock,
    ),
  };
}

export function openInquiries(state: OfficeInquiryState): SchedulerInquiry[] {
  return state.inquiries
    .filter((inquiry) => inquiry.status === "open")
    .sort((a, b) => b.repliedAt.localeCompare(a.repliedAt) || a.firstName.localeCompare(b.firstName));
}

export function notesSummary(notes: InquiryNote[]): string {
  return notes
    .map((note) => `${note.author}: ${note.text}`)
    .join(" · ")
    .slice(0, 500);
}

export function normalizeInquiryState(raw: unknown, office: OfficeId): OfficeInquiryState {
  if (!raw || typeof raw !== "object") return createInitialInquiryState(office);
  const value = raw as Partial<OfficeInquiryState>;
  const inquiries = Array.isArray(value.inquiries) ? value.inquiries : [];
  return {
    schemaVersion: 1,
    office,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date().toISOString(),
    inquiries: inquiries.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Partial<SchedulerInquiry>;
      if (typeof row.id !== "string" || typeof row.firstName !== "string" || typeof row.phone !== "string") return [];
      if (row.office && row.office !== office) return [];
      return [
        {
          id: row.id,
          office,
          firstName: row.firstName,
          lastName: typeof row.lastName === "string" ? row.lastName : "",
          phone: row.phone,
          source: INQUIRY_SOURCES.includes(row.source as InquirySource) ? (row.source as InquirySource) : "text_reply",
          jobTitle: typeof row.jobTitle === "string" ? row.jobTitle : "",
          orderId: typeof row.orderId === "string" ? row.orderId : "",
          replyText: typeof row.replyText === "string" ? row.replyText : "",
          repliedAt: typeof row.repliedAt === "string" ? row.repliedAt : new Date().toISOString(),
          replies: Array.isArray(row.replies) ? row.replies : [],
          notes: Array.isArray(row.notes) ? row.notes : [],
          status: INQUIRY_STATUSES.includes(row.status as InquiryStatus) ? (row.status as InquiryStatus) : "open",
          bookingId: typeof row.bookingId === "string" ? row.bookingId : null,
          lastTextedAt: typeof row.lastTextedAt === "string" ? row.lastTextedAt : null,
          lastOutboundText: typeof row.lastOutboundText === "string" ? row.lastOutboundText : null,
          lastTextedBy: typeof row.lastTextedBy === "string" ? row.lastTextedBy : null,
          doNotText: row.doNotText === true,
          createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date().toISOString(),
          updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : new Date().toISOString(),
        } satisfies SchedulerInquiry,
      ];
    }),
  };
}

export function inquiryRepliedLabel(isoTimestamp: string): string {
  return formatPrettyDateTime(isoTimestamp);
}
