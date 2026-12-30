import { DEFAULT_IEC_INFO, IEC_PUBLIC_URL } from "./iecInfo";
import type { IecCandidate, IecInfo, IecMessageKey } from "./iecTypes";

export const IEC_SMS_LIMIT = 160;

/** GSM-7 basic set plus the extension characters that still fit one segment when counted as two. */
const GSM_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXT = "^{}\\[~]|€";

export const IEC_MESSAGE_TEMPLATES: Record<IecMessageKey, string> = {
  expressConfirmation:
    "Hi {first}, Express here! Your interview with us is {expressDay} {expressDate} at {expressTime}, 849 N Dobson Rd #107 Mesa. Bring 2 forms of ID. Reply YES to confirm",
  iecConfirmation:
    "Hi {first}, IEC group interview {iecDay} {iecDate} at {iecTime}. Ask for Nicole. Info: {link} Reply YES to confirm",
  reminder:
    "Hi {first}, reminder: IEC group interview tomorrow {iecTime}, 1352 W Southern Ave Ste 1 (black door). Arrive 15 min early. Reply YES to confirm",
  reminderMorning:
    "Hi {first}, reminder: IEC group interview today {iecTime}, 1352 W Southern Ave Ste 1 (black door). Arrive 15 min early. Reply YES to confirm",
  hireConfirmation:
    "Congrats {first}! IEC selected you. Start {startDate}, arrive 7:45, ask for Brittney. Info: {link} Reply YES",
  startReminder:
    "Hi {first}, see you tomorrow! IEC start 8 AM, arrive by 7:45, ask for Brittney. 1352 W Southern Ave Ste 1. Reply YES to confirm",
  startDayReminder:
    "Good morning {first}! Today's your first day at IEC. Arrive by 7:45, ask for Brittney. Reply YES when you're on your way",
  notSelected:
    "Hi {first}, thanks for interviewing with IEC. They went with other candidates this time, but we have more openings. Reply if you'd like to hear about them",
  interviewNoShow:
    "Hi {first}, we missed you at the IEC interview today. Reply if you'd still like to be considered for a future group",
};

export const IEC_MESSAGE_LABELS: Record<IecMessageKey, string> = {
  expressConfirmation: "Express interview confirmation",
  iecConfirmation: "IEC interview confirmation",
  reminder: "Evening-before reminder",
  reminderMorning: "Morning-of reminder",
  hireConfirmation: "Hire / start confirmation",
  startReminder: "Start reminder (Sunday evening)",
  startDayReminder: "Start reminder (morning of, if unconfirmed)",
  notSelected: "Not selected (manual)",
  interviewNoShow: "Interview no-show (manual)",
};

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

export function gsm7Length(text: string): number | null {
  let length = 0;
  for (const char of text) {
    if (GSM_BASIC.includes(char)) length += 1;
    else if (GSM_EXT.includes(char)) length += 2;
    else return null;
  }
  return length;
}

export function assertOneSegment(text: string): string {
  const length = gsm7Length(text);
  if (length == null) throw new Error("IEC texts must use plain GSM-7 characters, with no emoji.");
  if (length > IEC_SMS_LIMIT) throw new Error(`IEC text is ${length} characters; the limit is ${IEC_SMS_LIMIT}.`);
  if (/\bcall\b/i.test(text) && /\boffice\b/i.test(text)) {
    throw new Error("IEC texts must not tell the candidate to call the office.");
  }
  if (/\+?\d[\d\s().-]{8,}\d/.test(text)) throw new Error("IEC texts must not include a phone number.");
  return text;
}

function greetingName(firstName: string): string {
  const trimmed = firstName.trim();
  return trimmed || "there";
}

function shortDay(iso: string | null): string {
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

function shortDate(iso: string | null): string {
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function shortTime(value: string | null): string {
  if (!value) return "";
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return value;
  const hours = Number(match[1]);
  const minutes = match[2];
  const suffix = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 || 12;
  return minutes === "00" ? `${hour12} ${suffix}` : `${hour12}:${minutes} ${suffix}`;
}

export function iecTemplateValues(candidate: IecCandidate): Record<string, string> {
  const hire = candidate.hireDetails;
  return {
    first: greetingName(candidate.firstName),
    expressDay: shortDay(candidate.expressInterviewDate),
    expressDate: shortDate(candidate.expressInterviewDate),
    expressTime: shortTime(candidate.expressInterviewTime),
    iecDay: shortDay(candidate.iecInterviewDate),
    iecDate: shortDate(candidate.iecInterviewDate),
    iecTime: shortTime(candidate.iecInterviewTime),
    startDate: shortDate(hire?.startDate || null) || "TBD",
    link: IEC_PUBLIC_URL,
  };
}

export function renderIecTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z]+)\}/g, (_, key: string) => values[key] ?? `{${key}}`).trim();
}

export function previewIecMessages(
  candidate: IecCandidate,
  _recruiterName = "",
  _info: IecInfo = DEFAULT_IEC_INFO,
  _now = new Date(),
): Record<IecMessageKey, string> {
  void _recruiterName;
  void _info;
  void _now;
  const values = iecTemplateValues(candidate);
  const rendered = {} as Record<IecMessageKey, string>;
  for (const key of IEC_MESSAGE_KEYS) {
    rendered[key] = renderIecTemplate(IEC_MESSAGE_TEMPLATES[key], values);
  }
  return rendered;
}
