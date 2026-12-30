import { DEFAULT_IEC_INFO } from "./iecInfo";
import { EXPRESS_IEC_OFFICES, positionLabel } from "./iecOffices";
import { reminderDayWord } from "./iecTexting";
import { formatPhoenixISODate } from "./time";
import type { IecCandidate, IecInfo, IecMessageKey, IecPositionType } from "./iecTypes";

/**
 * Mesa office wording for IEC interview texts.
 * Addresses, dress code, hours, and pay notes come from the editable IEC info record.
 *
 * Tokens:
 * {expressOfficeBlock} {expressDate} {expressTime} {expressContact}
 * {recruiter} {expressOfficeName}
 * {iecAddress} {iecDate} {iecTime} {dressCode} {iecContact} {collectionsLine}
 * {dayWord} {position} {startDay} {startDate} {startTime} {arriveBy}
 * {startContact} {hours} {pay}
 */
export const IEC_MESSAGE_TEMPLATES: Record<IecMessageKey, string> = {
  expressConfirmation: `{expressOfficeBlock}

Your interview is booked for {expressDate} at {expressTime}.
Please bring two forms of valid ID or Passport (they cannot be expired).
Ensure all onboarding documents are completed prior to your interview as well.

Ask for {expressContact}.
Please reply YES to confirm.

Thank you,
{recruiter} @ {expressOfficeName}`,

  iecConfirmation: `GROUP INTERVIEW CONFIRMATION!!
Company: International Education Corporation
Address: {iecAddress}

Time: {iecDate} at {iecTime} DO NOT BE LATE!!!
Dress Code: {dressCode}
{collectionsLine}
Please ask for {iecContact} when you arrive.

PLEASE CONFIRM YOU HAVE RECEIVED THIS AND GOOD LUCK!!`,

  reminder: `GROUP INTERVIEW REMINDER!!
Company: International Education Corporation
Address: {iecAddress}

Time: {dayWord}, {iecDate} at {iecTime} DO NOT BE LATE!!!
Dress Code: {dressCode}

Please ask for {iecContact} when you arrive.

Please reply YES to confirm you will be there!`,

  hireConfirmation: `Congratulations, you have been selected for the {position} position! You're all set to start on {startDay}, {startDate} @ {startTime}.
PLEASE BE THERE BY {arriveBy}.
Please ask for {startContact}!
IEC: {startAddress}
Hours: {hours}
Pay: {pay}

Timekeeping: Please download the Express Jobs app to enter your hours every week (login: your email address), click on My Jobs, Hours, then enter and save your hours. SUBMIT by Monday at 5pm for the prior week.
*Please note* Attendance is monitored very closely during the first 60 days.
Attire: Business casual
Please reply to let us know you accept the position. Any questions, don't hesitate to reach out. Congrats again! :)`,

  startReminder: `Reminder!! You're all set to start on {startDay}, {startDate} @ {startTime}. Please ask for {startContact}! IEC: {startAddress} Hours: {hours}. Please be sure you're there 10-15 minutes early. Please reply YES to confirm!`,

  startDayReminder: `You're all set to start Today, {startDate} @ {startTime}. Please ask for {startContact}! IEC: {startAddress} Hours: {hours}. Please be sure you're there 10-15 minutes early.`,
};

export const IEC_COLLECTIONS_LINE =
  "This will be an interview for the collections position working with an online university call center.";

export const IEC_MESSAGE_LABELS: Record<IecMessageKey, string> = {
  expressConfirmation: "Express interview confirmation",
  iecConfirmation: "IEC interview confirmation",
  reminder: "Morning-before / day-of reminder",
  hireConfirmation: "Hire / start confirmation",
  startReminder: "Start reminder (day before)",
  startDayReminder: "Start reminder (morning of)",
};

export const IEC_MESSAGE_KEYS: IecMessageKey[] = [
  "expressConfirmation",
  "iecConfirmation",
  "reminder",
  "hireConfirmation",
  "startReminder",
  "startDayReminder",
];

function dash(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? "";
  return trimmed || "—";
}

function prettyDay(iso: string | null): string {
  if (!iso) return "—";
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function weekdayName(iso: string | null): string {
  if (!iso) return "—";
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return "—";
  return new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

function prettyTime(value: string | null): string {
  if (!value) return "—";
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return value;
  const hours = Number(match[1]);
  const minutes = match[2];
  const suffix = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 || 12;
  return minutes === "00" ? `${hour12}${suffix}` : `${hour12}:${minutes} ${suffix}`;
}

export function iecTemplateValues(
  candidate: IecCandidate,
  recruiterName: string,
  info: IecInfo = DEFAULT_IEC_INFO,
  now = new Date(),
): Record<string, string> {
  const hire = candidate.hireDetails;
  const office = EXPRESS_IEC_OFFICES[candidate.office];
  const positionType = (candidate.positionType ?? "other") as IecPositionType;
  const today = formatPhoenixISODate(now);
  const mesaBlock = [
    "Express Employment Professionals",
    info.expressMesaAddress,
    info.expressMesaNote ? `(${info.expressMesaNote.replace(/^\(|\)$/g, "")})` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    firstName: candidate.firstName,
    lastName: candidate.lastName,
    expressOfficeBlock: candidate.office === "mesa" ? mesaBlock : expressOfficeBlockFallback(candidate.office),
    expressOfficeName: office.signoffOffice,
    expressDate: prettyDay(candidate.expressInterviewDate),
    expressTime: prettyTime(candidate.expressInterviewTime),
    expressContact: dash(candidate.expressContact || recruiterName),
    recruiter: dash(recruiterName),
    iecAddress: info.interviewAddress,
    iecDate: prettyDay(candidate.iecInterviewDate),
    iecTime: prettyTime(candidate.iecInterviewTime),
    dressCode: dash(candidate.dressCode || info.dressCode),
    iecContact: dash(candidate.iecContact),
    collectionsLine: positionType === "collections" ? `\n${IEC_COLLECTIONS_LINE}\n` : "",
    dayWord: reminderDayWord(candidate.iecInterviewDate, today),
    startAddress: info.startAddress,
    position: dash(candidate.position || positionLabel(positionType)),
    startDay: weekdayName(hire?.startDate || null),
    startDate: prettyDay(hire?.startDate || null),
    startTime: prettyTime(hire?.startTime || null),
    arriveBy: dash(hire?.arriveBy),
    startContact: dash(hire?.startContact || hire?.reportToContact),
    hours: dash(hire?.hours || hire?.shift || info.schedule),
    pay: dash(hire?.payRate || candidate.payRate),
  };
}

function expressOfficeBlockFallback(office: IecCandidate["office"]): string {
  const info = EXPRESS_IEC_OFFICES[office];
  const lines = ["Express Employment Professionals"];
  if (info.address) lines.push(info.address);
  else lines.push("TODO: add this office's street address");
  if (info.addressNote) lines.push(info.addressNote);
  return lines.join("\n");
}

export function renderIecTemplate(template: string, values: Record<string, string>): string {
  return template
    .replace(/\{([a-zA-Z]+)\}/g, (_, key: string) => values[key] ?? `{${key}}`)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function previewIecMessages(
  candidate: IecCandidate,
  recruiterName: string,
  info: IecInfo = DEFAULT_IEC_INFO,
  now = new Date(),
): Record<IecMessageKey, string> {
  const values = iecTemplateValues(candidate, recruiterName, info, now);
  return {
    expressConfirmation: renderIecTemplate(IEC_MESSAGE_TEMPLATES.expressConfirmation, values),
    iecConfirmation: renderIecTemplate(IEC_MESSAGE_TEMPLATES.iecConfirmation, values),
    reminder: renderIecTemplate(IEC_MESSAGE_TEMPLATES.reminder, values),
    hireConfirmation: renderIecTemplate(IEC_MESSAGE_TEMPLATES.hireConfirmation, values),
    startReminder: renderIecTemplate(IEC_MESSAGE_TEMPLATES.startReminder, values),
    startDayReminder: renderIecTemplate(IEC_MESSAGE_TEMPLATES.startDayReminder, values),
  };
}
