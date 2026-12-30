import { gsm7Length, IEC_SMS_LIMIT } from "./iecTemplates";

export const SELECTED_TEXT_LIMIT = IEC_SMS_LIMIT;

export function renderSelectedText(template: string, firstName: string): string {
  const first = firstName.trim() || "Hi there";
  return template.replace(/\{first name\}/gi, first).trim();
}

export function selectedTextCount(template: string): number | null {
  return gsm7Length(template);
}

export function selectedTextWarning(template: string): string | null {
  const length = gsm7Length(template);
  if (length == null) return "No emoji. Use plain GSM-7 characters.";
  if (length > SELECTED_TEXT_LIMIT) return `${length} characters; warning past ${SELECTED_TEXT_LIMIT}.`;
  return null;
}

export function assertSelectedText(template: string): string {
  const sample = renderSelectedText(template, "Sample");
  const blank = renderSelectedText(template, "");
  for (const body of [template, sample, blank]) {
    const length = gsm7Length(body);
    if (length == null) throw new Error("IEC texts must use plain GSM-7 characters, with no emoji.");
    if (length > SELECTED_TEXT_LIMIT) throw new Error(`IEC text is ${length} characters; the limit is ${SELECTED_TEXT_LIMIT}.`);
  }
  if (!template.trim()) throw new Error("Write the text first.");
  return template.trim();
}

export function iecSelectedTextingOn(env: NodeJS.Dict<string> = process.env): boolean {
  if (env.IEC_TEXTING_ENABLED?.trim().toLowerCase() !== "true") return false;
  const mode = env.TEXTING_MODE?.trim().toLowerCase() ?? "";
  return mode !== "off";
}
