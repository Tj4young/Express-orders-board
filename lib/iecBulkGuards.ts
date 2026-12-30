import { gsm7Length, IEC_SMS_LIMIT } from "./iecTemplates";

export const PIPELINE_RESEND_GAP_MS = 24 * 60 * 60 * 1000;
export const BULK_THROTTLE_MS = 250;

export function firstNameToken(firstName: string): string {
  const trimmed = firstName.trim();
  return trimmed || "Hi there";
}

/** Replace {first}. Empty names become the fallback greeting "Hi there". */
export function renderPipelineText(template: string, firstName: string): string {
  const first = firstName.trim();
  if (!first) {
    return template
      .replace(/Hi \{first\}/gi, "Hi there")
      .replace(/\{first\}/g, "Hi there")
      .trim();
  }
  return template.replace(/\{first\}/g, first).trim();
}

export function assertPipelineMessage(text: string): string {
  const length = gsm7Length(text);
  if (length == null) throw new Error("Pipeline texts must use plain GSM-7 characters, with no emoji.");
  if (length > IEC_SMS_LIMIT) throw new Error(`Pipeline text is ${length} characters; the limit is ${IEC_SMS_LIMIT}.`);
  if (/\bcall\s+(the\s+)?office\b/i.test(text)) {
    throw new Error("Pipeline texts must not tell the candidate to call the office.");
  }
  return text;
}

export function previewPipelineMessage(template: string, firstName: string): { body: string; length: number | null; error: string | null } {
  try {
    const rendered = renderPipelineText(template, firstName);
    const sample = firstName.trim() ? rendered : renderPipelineText(template, "");
    assertPipelineMessage(sample);
    return { body: rendered, length: gsm7Length(rendered), error: null };
  } catch (error) {
    return {
      body: renderPipelineText(template, firstName),
      length: gsm7Length(renderPipelineText(template, firstName)),
      error: error instanceof Error ? error.message : "That message cannot be sent.",
    };
  }
}

export function textedWithinDay(lastTextedAt: string | null, now: Date): boolean {
  if (!lastTextedAt) return false;
  const at = Date.parse(lastTextedAt);
  if (!Number.isFinite(at)) return false;
  return now.getTime() - at < PIPELINE_RESEND_GAP_MS;
}

export function classifyPipelineReply(text: string): "interested" | "not_interested" | "stop" | "other" {
  const trimmed = text.trim();
  const compact = trimmed.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (["stop", "stopall", "unsubscribe", "cancel", "end", "quit"].includes(compact) || /^stop\b/i.test(trimmed)) {
    return "stop";
  }
  const lower = trimmed.toLowerCase();
  if (/\b(not interested|no thanks|no thank you|don't text|do not text)\b/.test(lower) || ["no", "n", "nope"].includes(compact)) {
    return "not_interested";
  }
  if (
    ["yes", "y", "yeah", "yep", "interested", "confirm", "confirmed"].includes(compact) ||
    /\b(yes|interested|available|what time|when|schedule|interview)\b/.test(lower) ||
    /\?/.test(trimmed) ||
    /\b\d{1,2}(:\d{2})?\s*(am|pm)\b/i.test(trimmed)
  ) {
    return "interested";
  }
  return "other";
}

export function isStopReply(text: string): boolean {
  return classifyPipelineReply(text) === "stop";
}
