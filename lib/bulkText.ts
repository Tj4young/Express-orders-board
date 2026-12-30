import { gsm7Length } from "./iecTemplates";
import type { OfficeId } from "./types";

export const BULK_SMS_WARN = 160;
export const BULK_SMS_MAX = 1000;
export const BULK_RESEND_GAP_MS = 24 * 60 * 60 * 1000;
export const TEXTING_NOT_SET_UP = "Texting not set up yet";

export type BulkTextList = "zip" | "inquiries" | "matches" | "iec";

export type BulkTextPerson = {
  id: string;
  name: string;
  firstName: string;
  phone: string;
  lastTextedAt: string | null;
  lastOutboundText: string | null;
  lastTextedBy: string | null;
  doNotText: boolean;
  recentlyTexted?: boolean;
};

export type BulkSkip = {
  id: string;
  name: string;
  phone: string;
  reason: string;
};

export type BulkRecipientPreview = {
  id: string;
  name: string;
  phone: string;
  firstName: string;
  skipReason: string | null;
};

const CALL_OFFICE_RE = /(?<!don't\s)(?<!do not\s)(?<!pls don't\s)\bcall\s+(the\s+)?office\b/i;

export function officeShortName(office: OfficeId): string {
  return office === "tempe" ? "Tempe" : "Mesa";
}

export function firstNameFromFullName(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean)[0] ?? "";
}

export function greetingFor(firstName: string): string {
  const trimmed = firstName.trim();
  return trimmed ? `Hi ${trimmed}` : "Hi there";
}

export function defaultBulkTemplate(list: BulkTextList, office: OfficeId, extras: { position?: string } = {}): string {
  const city = officeShortName(office);
  if (list === "zip") {
    return `Hi {first name}, Express ${city} here about your ZipRecruiter application. Still interested? Reply YES and we'll set up an interview.`;
  }
  if (list === "inquiries") {
    return `Hi {first name}, Express ${city} here. Still ready to book a phone interview? Reply YES and we'll set up a time.`;
  }
  if (list === "iec") {
    return "Hi {first name}, ";
  }
  const position = extras.position?.trim() || "this job";
  return `Hi {first name}, Express ${city} here about ${position}. Interested? Reply YES.`;
}

/** Fill {first name} / {first}. Empty names become the greeting "Hi there". */
export function renderBulkTemplate(
  template: string,
  firstName: string,
  extras: { office?: OfficeId; position?: string } = {},
): string {
  const first = firstName.trim();
  let text = template.trim();
  if (extras.office) {
    const city = officeShortName(extras.office);
    text = text.replaceAll("{Office}", city).replaceAll("{office}", city);
  }
  if (extras.position) text = text.replaceAll("{position}", extras.position);
  if (!first) {
    return text
      .replace(/Hi \{first name\}/gi, "Hi there")
      .replace(/Hi \{first\}/gi, "Hi there")
      .replaceAll("{first name}", "there")
      .replaceAll("{first}", "there")
      .trim();
  }
  return text.replaceAll("{first name}", first).replaceAll("{first}", first).trim();
}

export function bulkSegmentLength(text: string): number | null {
  return gsm7Length(text);
}

export function bulkMessageIssue(text: string): string | null {
  const body = text.trim();
  if (!body) return "Write the text first.";
  const length = gsm7Length(body);
  if (length == null) return "Texts must use plain letters, with no emoji.";
  if (length > BULK_SMS_MAX) return `That text is ${length} characters; Whippy allows ${BULK_SMS_MAX}.`;
  if (CALL_OFFICE_RE.test(body)) return "Texts must not tell people to call the office.";
  return null;
}

export function previewBulkMessage(
  template: string,
  firstName: string,
  extras: { office?: OfficeId; position?: string } = {},
): { body: string; length: number | null; warning: string | null; error: string | null } {
  const body = renderBulkTemplate(template, firstName, extras);
  const length = gsm7Length(body);
  const error = bulkMessageIssue(body);
  const warning = !error && length != null && length > BULK_SMS_WARN ? `Over ${BULK_SMS_WARN} characters (more than one SMS segment).` : null;
  return { body, length, warning, error };
}

export function textedWithinDay(lastTextedAt: string | null | undefined, now: Date): boolean {
  if (!lastTextedAt) return false;
  const at = Date.parse(lastTextedAt);
  if (!Number.isFinite(at)) return false;
  return now.getTime() - at < BULK_RESEND_GAP_MS;
}

export function skipReasonForPerson(
  person: Pick<BulkTextPerson, "doNotText" | "lastTextedAt" | "recentlyTexted">,
  options: { optedOut: boolean; overrideRecent: boolean; now: Date },
): string | null {
  if (person.doNotText || options.optedOut) return "Opted out / do not text";
  if (!options.overrideRecent && (textedWithinDay(person.lastTextedAt, options.now) || person.recentlyTexted)) {
    return "Texted in the last 24 hours";
  }
  return null;
}

export function formatTextedBadge(iso: string | null | undefined): string {
  if (!iso) return "";
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return "";
  const label = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Phoenix",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(time));
  return `Texted ${label}`;
}

export function parseSenderName(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").slice(0, 40);
}
