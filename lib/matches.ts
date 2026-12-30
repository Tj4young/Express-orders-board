import { BoardError } from "./board";
import { normalizeUsPhone } from "./iec";
import { gsm7Length } from "./iecTemplates";
import { OFFICES } from "./offices";
import type { OfficeId, Order } from "./types";

export const MATCH_LIST_MAX = 20;
export const MATCH_SMS_LIMIT = 160;
export const MATCH_RESEND_GAP_MS = 24 * 60 * 60 * 1000;

export const MATCH_BUCKETS = ["interested", "not_interested", "no_reply", "needs_look"] as const;
export type MatchBucket = (typeof MATCH_BUCKETS)[number];

export const MATCH_BUCKET_LABELS: Record<MatchBucket, string> = {
  interested: "Interested",
  not_interested: "Not interested",
  no_reply: "No reply yet",
  needs_look: "Needs a look",
};

export type MatchCandidateInput = {
  rank: number;
  firstName: string;
  lastName: string;
  phone: string;
  tier: string;
  reason: string;
  recentlyTexted: boolean;
  lastTextedAt: string | null;
  q4Id: string | null;
};

export type MatchPushInput = {
  orderId: string;
  generatedAt: string;
  source: string;
  candidates: MatchCandidateInput[];
};

export type MatchPerson = MatchCandidateInput & {
  bucket: MatchBucket;
  textedAt: string | null;
  lastReplyText: string | null;
  lastReplyAt: string | null;
  lastOutboundText: string | null;
  lastTextedBy: string | null;
};

export type OrderMatchList = {
  orderId: string;
  generatedAt: string;
  source: string;
  receivedAt: string;
  candidates: MatchPerson[];
};

export type DoNotTextRecord = {
  phone: string;
  at: string;
  reason: string;
};

export type LastTextedOrder = {
  orderId: string;
  at: string;
};

export type MatchesState = {
  schemaVersion: number;
  lists: Record<string, OrderMatchList>;
  doNotText: Record<string, DoNotTextRecord>;
  lastTextedOrder: Record<string, LastTextedOrder>;
};

export type MatchListView = OrderMatchList & {
  office: OfficeId;
  client: string;
  position: string;
  payRate: string;
  city: string;
  defaultMessage: string;
};

const CSV_HEADERS: Record<string, keyof MatchCandidateInput | "ignore"> = {
  rank: "rank",
  firstname: "firstName",
  lastname: "lastName",
  phone: "phone",
  tier: "tier",
  reason: "reason",
  recentlytexted: "recentlyTexted",
  lasttextedat: "lastTextedAt",
  q4id: "q4Id",
};

export function createInitialMatchesState(): MatchesState {
  return { schemaVersion: 1, lists: {}, doNotText: {}, lastTextedOrder: {} };
}

export function phoneKey(phone: string): string {
  return phone.replace(/\D/g, "").slice(-10);
}

export function isMatchBucket(value: unknown): value is MatchBucket {
  return typeof value === "string" && (MATCH_BUCKETS as readonly string[]).includes(value);
}

function clip(value: unknown, label: string, max: number, required: boolean): string {
  if (value == null || value === "") {
    if (required) throw new BoardError(`Enter a ${label.toLowerCase()}.`);
    return "";
  }
  if (typeof value !== "string" && typeof value !== "number") {
    throw new BoardError(`Enter a ${label.toLowerCase()}.`);
  }
  const trimmed = String(value).trim().replace(/\s+/g, " ");
  if (!trimmed) {
    if (required) throw new BoardError(`Enter a ${label.toLowerCase()}.`);
    return "";
  }
  if (trimmed.length > max) throw new BoardError(`${label} needs to be ${max} characters or fewer.`);
  return trimmed;
}

function parseRank(value: unknown): number {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  if (!Number.isInteger(number) || number < 1 || number > MATCH_LIST_MAX) {
    throw new BoardError(`Rank needs to be a whole number from 1 to ${MATCH_LIST_MAX}.`);
  }
  return number;
}

function parseBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (value == null || value === "") return false;
  if (typeof value === "number") return value !== 0;
  if (typeof value !== "string") throw new BoardError("Recently texted needs to be true or false.");
  const normalized = value.trim().toLowerCase();
  if (["true", "yes", "y", "1"].includes(normalized)) return true;
  if (["false", "no", "n", "0"].includes(normalized)) return false;
  throw new BoardError("Recently texted needs to be true or false.");
}

function parseIsoOrNull(value: unknown, label: string): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new BoardError(`${label} needs to be an ISO timestamp or empty.`);
  const trimmed = value.trim();
  if (!trimmed) return null;
  const time = Date.parse(trimmed);
  if (!Number.isFinite(time)) throw new BoardError(`${label} needs to be an ISO timestamp or empty.`);
  return new Date(time).toISOString();
}

function parseGeneratedAt(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new BoardError("Enter generatedAt as an ISO timestamp.");
  const time = Date.parse(value.trim());
  if (!Number.isFinite(time)) throw new BoardError("Enter generatedAt as an ISO timestamp.");
  return new Date(time).toISOString();
}

export function parseMatchCandidate(raw: unknown, index: number): MatchCandidateInput {
  if (!raw || typeof raw !== "object") throw new BoardError(`Candidate ${index + 1} is missing details.`);
  const row = raw as Record<string, unknown>;
  return {
    rank: parseRank(row.rank ?? index + 1),
    firstName: clip(row.firstName, "First name", 40, false),
    lastName: clip(row.lastName, "Last name", 40, false),
    phone: normalizeUsPhone(typeof row.phone === "string" || typeof row.phone === "number" ? String(row.phone) : ""),
    tier: clip(row.tier, "Tier", 40, false),
    reason: clip(row.reason, "Reason", 160, false),
    recentlyTexted: parseBool(row.recentlyTexted),
    lastTextedAt: parseIsoOrNull(row.lastTextedAt, "Last texted at"),
    q4Id: clip(row.q4Id, "Q4 ID", 80, false) || null,
  };
}

function uniquePhones(candidates: MatchCandidateInput[]): MatchCandidateInput[] {
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const key = phoneKey(candidate.phone);
    if (seen.has(key)) throw new BoardError("Each candidate on a list needs a different phone number.");
    seen.add(key);
  }
  return candidates;
}

export function parseMatchPush(body: unknown): MatchPushInput {
  if (!body || typeof body !== "object") throw new BoardError("The match list was empty.");
  const raw = body as Record<string, unknown>;
  const orderId = clip(raw.orderId, "Order id", 80, true);
  const source = clip(raw.source, "Source", 80, true);
  const generatedAt = parseGeneratedAt(raw.generatedAt);
  if (!Array.isArray(raw.candidates)) throw new BoardError("Send a candidates list.");
  if (raw.candidates.length === 0) throw new BoardError("Send at least one candidate.");
  if (raw.candidates.length > MATCH_LIST_MAX) {
    throw new BoardError(`A match list can have at most ${MATCH_LIST_MAX} candidates.`);
  }
  const candidates = uniquePhones(raw.candidates.map((row, index) => parseMatchCandidate(row, index)));
  candidates.sort((a, b) => a.rank - b.rank || a.lastName.localeCompare(b.lastName));
  return { orderId, generatedAt, source, candidates };
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_]+/g, "");
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(cell);
      cell = "";
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      continue;
    }
    cell += char;
  }
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

export function parseMatchCsv(text: string, orderId: string, source = "csv"): MatchPushInput {
  const id = clip(orderId, "Order id", 80, true);
  const rows = parseCsvRows(text);
  if (rows.length < 2) throw new BoardError("The CSV needs a header row and at least one candidate.");
  const headers = rows[0].map(normalizeHeader);
  const mapped = headers.map((header) => CSV_HEADERS[header] ?? null);
  if (!mapped.includes("phone") || !mapped.includes("rank")) {
    throw new BoardError("CSV headers need Rank and Phone, plus the other match columns.");
  }
  const candidates = rows.slice(1).map((cells, index) => {
    const raw: Record<string, unknown> = {};
    mapped.forEach((key, column) => {
      if (!key) return;
      raw[key] = cells[column] ?? "";
    });
    return parseMatchCandidate(raw, index);
  });
  if (candidates.length > MATCH_LIST_MAX) {
    throw new BoardError(`A match list can have at most ${MATCH_LIST_MAX} candidates.`);
  }
  return parseMatchPush({
    orderId: id,
    generatedAt: new Date().toISOString(),
    source: clip(source, "Source", 80, true) || "csv",
    candidates,
  });
}

export function emptyMatchPerson(input: MatchCandidateInput): MatchPerson {
  return {
    ...input,
    bucket: "no_reply",
    textedAt: null,
    lastReplyText: null,
    lastReplyAt: null,
    lastOutboundText: null,
    lastTextedBy: null,
  };
}

export function replaceOrderList(
  state: MatchesState,
  input: MatchPushInput,
  now: Date,
): { state: MatchesState; list: OrderMatchList } {
  const previous = state.lists[input.orderId];
  const kept = new Map((previous?.candidates ?? []).map((person) => [phoneKey(person.phone), person]));
  const candidates = input.candidates.map((row) => {
    const prior = kept.get(phoneKey(row.phone));
    if (!prior) return emptyMatchPerson(row);
    return {
      ...row,
      bucket: prior.bucket,
      textedAt: prior.textedAt,
      lastReplyText: prior.lastReplyText,
      lastReplyAt: prior.lastReplyAt,
      lastOutboundText: prior.lastOutboundText,
      lastTextedBy: prior.lastTextedBy ?? null,
    };
  });
  const list: OrderMatchList = {
    orderId: input.orderId,
    generatedAt: input.generatedAt,
    source: input.source,
    receivedAt: now.toISOString(),
    candidates,
  };
  return {
    list,
    state: {
      ...state,
      lists: { ...state.lists, [input.orderId]: list },
    },
  };
}

export function greetingName(firstName: string): string {
  const trimmed = firstName.trim();
  return trimmed ? `Hi ${trimmed}` : "Hi there";
}

export function defaultMatchMessage(input: {
  firstName: string;
  position: string;
  city: string;
  pay: string;
}): string {
  const city = input.city.replace(/, AZ$/i, "").trim() || input.city;
  return `${greetingName(input.firstName)}, Express here! ${input.position} in ${city}, ${input.pay}. Interested? Reply YES. Pls don't call office`;
}

export function matchSegmentLength(text: string): number | null {
  return gsm7Length(text);
}

export function assertMatchSegment(text: string): string {
  const body = text.trim();
  if (!body) throw new BoardError("The text was empty.");
  const length = gsm7Length(body);
  if (length == null) throw new BoardError("Match texts must use plain GSM-7 characters, with no emoji.");
  if (length > MATCH_SMS_LIMIT) {
    throw new BoardError(`That text is ${length} characters; the limit is ${MATCH_SMS_LIMIT}.`);
  }
  return body;
}

export function recentlyTextedForOrder(person: MatchPerson, now: Date): boolean {
  if (!person.textedAt) return false;
  return now.getTime() - Date.parse(person.textedAt) < MATCH_RESEND_GAP_MS;
}

const STOP_RE = /\b(stop|unsubscribe)\b|stop texting/i;
const NOT_INTERESTED_RE = /^(no|nope|n)\b|\bnot interested\b|\bwrong number\b/i;
const INTERESTED_WORD_RE = /^(yes|y)\b|\binterested\b/i;
const TIME_RE = /\b\d{1,2}(:\d{2})?\s*(a\.?m\.?|p\.?m\.?)\b|\btomorrow(\s+at)?\s+\d{1,2}\b/i;
const QUESTION_START_RE = /^(what|when|where|how|is|does|can)\b/i;

export function isStopReply(text: string): boolean {
  return STOP_RE.test(text.trim());
}

export function classifyMatchReply(text: string): MatchBucket {
  const trimmed = text.trim();
  if (!trimmed) return "needs_look";
  if (isStopReply(trimmed) || NOT_INTERESTED_RE.test(trimmed)) return "not_interested";
  if (INTERESTED_WORD_RE.test(trimmed)) return "interested";
  if (TIME_RE.test(trimmed)) return "interested";
  if (trimmed.includes("?") || QUESTION_START_RE.test(trimmed)) return "interested";
  return "needs_look";
}

export function findPersonByPhone(list: OrderMatchList | undefined, phone: string): MatchPerson | null {
  if (!list) return null;
  const key = phoneKey(phone);
  return list.candidates.find((person) => phoneKey(person.phone) === key) ?? null;
}

export function findTextedMatch(
  state: MatchesState,
  phone: string,
): { list: OrderMatchList; person: MatchPerson } | null {
  const key = phoneKey(phone);
  const recent = state.lastTextedOrder[key];
  if (recent) {
    const list = state.lists[recent.orderId];
    const person = findPersonByPhone(list, phone);
    if (list && person?.textedAt) return { list, person };
  }
  let best: { list: OrderMatchList; person: MatchPerson } | null = null;
  for (const list of Object.values(state.lists)) {
    const person = findPersonByPhone(list, phone);
    if (!person?.textedAt) continue;
    if (!best || person.textedAt > (best.person.textedAt ?? "")) best = { list, person };
  }
  return best;
}

export function applyMatchReply(
  state: MatchesState,
  phone: string,
  text: string,
  now: Date,
): { state: MatchesState; matched: boolean; bucket: MatchBucket | null; stop: boolean } {
  const stop = isStopReply(text);
  let next = state;
  if (stop) next = markDoNotText(next, phone, text, now);
  const hit = findTextedMatch(next, phone);
  if (!hit) return { state: next, matched: false, bucket: null, stop };
  const bucket = classifyMatchReply(text);
  const key = phoneKey(phone);
  const candidates = hit.list.candidates.map((person) =>
    phoneKey(person.phone) === key
      ? {
          ...person,
          bucket,
          lastReplyText: text.trim().slice(0, 500),
          lastReplyAt: now.toISOString(),
        }
      : person,
  );
  const list = { ...hit.list, candidates };
  return {
    matched: true,
    bucket,
    stop,
    state: { ...next, lists: { ...next.lists, [list.orderId]: list } },
  };
}

export function markDoNotText(state: MatchesState, phone: string, reason: string, now: Date): MatchesState {
  const e164 = safeE164(phone);
  if (!e164) return state;
  const key = phoneKey(e164);
  return {
    ...state,
    doNotText: {
      ...state.doNotText,
      [key]: { phone: e164, at: now.toISOString(), reason: reason.trim().slice(0, 200) },
    },
  };
}

export function isDoNotText(state: MatchesState, phone: string): boolean {
  return Boolean(state.doNotText[phoneKey(phone)]);
}

export function recordMatchSend(
  state: MatchesState,
  orderId: string,
  phone: string,
  body: string,
  now: Date,
  senderName = "",
): MatchesState {
  const list = state.lists[orderId];
  if (!list) throw new BoardError("That order has no match list.", 404);
  const key = phoneKey(phone);
  const person = findPersonByPhone(list, phone);
  if (!person) throw new BoardError("That person is not on this match list.", 404);
  const at = now.toISOString();
  const candidates: MatchPerson[] = list.candidates.map((row) => {
    if (phoneKey(row.phone) !== key) return row;
    const bucket: MatchBucket = row.bucket === "no_reply" || !row.lastReplyAt ? "no_reply" : row.bucket;
    return {
      ...row,
      textedAt: at,
      lastOutboundText: body,
      recentlyTexted: true,
      lastTextedAt: at,
      lastTextedBy: senderName.trim() || row.lastTextedBy,
      bucket,
    };
  });
  return {
    ...state,
    lists: { ...state.lists, [orderId]: { ...list, candidates } },
    lastTextedOrder: { ...state.lastTextedOrder, [key]: { orderId, at } },
  };
}

export function moveMatchBucket(
  state: MatchesState,
  orderId: string,
  phone: string,
  bucket: MatchBucket,
): MatchesState {
  const list = state.lists[orderId];
  if (!list) throw new BoardError("That order has no match list.", 404);
  const key = phoneKey(phone);
  if (!findPersonByPhone(list, phone)) throw new BoardError("That person is not on this match list.", 404);
  const candidates = list.candidates.map((person) => (phoneKey(person.phone) === key ? { ...person, bucket } : person));
  return { ...state, lists: { ...state.lists, [orderId]: { ...list, candidates } } };
}

export function matchCounts(state: MatchesState): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const [orderId, list] of Object.entries(state.lists)) counts[orderId] = list.candidates.length;
  return counts;
}

export function viewForOrder(list: OrderMatchList, order: Order): MatchListView {
  const city = OFFICES[order.office].city;
  return {
    ...list,
    office: order.office,
    client: order.client,
    position: order.position,
    payRate: order.payRate,
    city,
    defaultMessage: defaultMatchMessage({
      firstName: "{first}",
      position: order.position,
      city,
      pay: order.payRate,
    }).replace("Hi {first}", "{Hi first|Hi there}"),
  };
}

export function orderAcceptsMatches(order: Order | undefined): order is Order {
  return Boolean(order && !order.dateFilled && !order.competitorFilledAt);
}

function safeE164(phone: string): string | null {
  try {
    return normalizeUsPhone(phone);
  } catch {
    const digits = phone.replace(/\D/g, "");
    if (digits.length === 10) return `+1${digits}`;
    if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
    return phone.startsWith("+") ? phone : null;
  }
}

function asPerson(value: unknown): MatchPerson | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  try {
    const input = parseMatchCandidate(row, 0);
    return {
      ...input,
      bucket: isMatchBucket(row.bucket) ? row.bucket : "no_reply",
      textedAt: typeof row.textedAt === "string" ? row.textedAt : null,
      lastReplyText: typeof row.lastReplyText === "string" ? row.lastReplyText : null,
      lastReplyAt: typeof row.lastReplyAt === "string" ? row.lastReplyAt : null,
      lastOutboundText: typeof row.lastOutboundText === "string" ? row.lastOutboundText : null,
      lastTextedBy: typeof row.lastTextedBy === "string" ? row.lastTextedBy : null,
    };
  } catch {
    return null;
  }
}

export function normalizeMatchesState(raw: unknown): MatchesState {
  const empty = createInitialMatchesState();
  if (!raw || typeof raw !== "object") return empty;
  const value = raw as Record<string, unknown>;
  const lists: Record<string, OrderMatchList> = {};
  if (value.lists && typeof value.lists === "object") {
    for (const [orderId, item] of Object.entries(value.lists as Record<string, unknown>)) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const candidates = Array.isArray(row.candidates) ? row.candidates.flatMap((person) => asPerson(person) ?? []) : [];
      lists[orderId] = {
        orderId,
        generatedAt: typeof row.generatedAt === "string" ? row.generatedAt : new Date(0).toISOString(),
        source: typeof row.source === "string" ? row.source : "unknown",
        receivedAt: typeof row.receivedAt === "string" ? row.receivedAt : new Date(0).toISOString(),
        candidates,
      };
    }
  }
  const doNotText: Record<string, DoNotTextRecord> = {};
  if (value.doNotText && typeof value.doNotText === "object") {
    for (const [key, item] of Object.entries(value.doNotText as Record<string, unknown>)) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      if (typeof row.phone !== "string") continue;
      doNotText[key] = {
        phone: row.phone,
        at: typeof row.at === "string" ? row.at : new Date(0).toISOString(),
        reason: typeof row.reason === "string" ? row.reason : "",
      };
    }
  }
  const lastTextedOrder: Record<string, LastTextedOrder> = {};
  if (value.lastTextedOrder && typeof value.lastTextedOrder === "object") {
    for (const [key, item] of Object.entries(value.lastTextedOrder as Record<string, unknown>)) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      if (typeof row.orderId !== "string" || typeof row.at !== "string") continue;
      lastTextedOrder[key] = { orderId: row.orderId, at: row.at };
    }
  }
  return { schemaVersion: 1, lists, doNotText, lastTextedOrder };
}
