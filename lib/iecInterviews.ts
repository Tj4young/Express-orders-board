import { candidateName, formatUsPhone } from "./iec";
import type { IecCandidate, IecConfirmationStatus, IecOutcome } from "./iecTypes";

export type InterviewResultLabel = "HIRED" | "NOT HIRED" | "Withdrew" | "NCNS" | "";

export type InterviewSession = {
  key: string;
  date: string | null;
  time: string | null;
  upcoming: boolean;
  rows: Array<IecCandidate & { prior?: import("./iecPrior").PriorSummary | null }>;
};

export function reminderTextsSent(candidate: IecCandidate): boolean {
  return candidate.messages.reminder.status === "sent" || candidate.messages.reminderMorning.status === "sent";
}

export function confirmedLabel(status: IecConfirmationStatus): "Y" | "N" | "" {
  if (status === "confirmed") return "Y";
  if (status === "declined") return "N";
  return "";
}

export type ClassPersonStatus = "Hired" | "Confirmed" | "Not confirmed";

export function classPersonStatus(candidate: Pick<IecCandidate, "outcome" | "confirmationStatus">): ClassPersonStatus {
  if (candidate.outcome === "hired") return "Hired";
  if (candidate.confirmationStatus === "confirmed") return "Confirmed";
  return "Not confirmed";
}

export function classConfirmedCount(rows: Array<Pick<IecCandidate, "confirmationStatus">>): number {
  return rows.filter((row) => row.confirmationStatus === "confirmed").length;
}

export function resultLabel(outcome: IecOutcome): InterviewResultLabel {
  if (outcome === "hired") return "HIRED";
  if (outcome === "not_selected") return "NOT HIRED";
  if (outcome === "withdrew") return "Withdrew";
  if (outcome === "no_show") return "NCNS";
  return "";
}

export function interviewStamp(candidate: IecCandidate): { date: string | null; time: string | null } {
  if (candidate.iecInterviewDate) {
    return { date: candidate.iecInterviewDate, time: candidate.iecInterviewTime };
  }
  return { date: candidate.expressInterviewDate, time: candidate.expressInterviewTime };
}

function shortDay(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

function shortDate(iso: string): string {
  const [, month, day] = iso.split("-").map(Number);
  return `${month}/${day}`;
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

export function sessionTitle(session: InterviewSession): string {
  if (!session.date) return "Not scheduled";
  const time = shortTime(session.time);
  const confirmed = classConfirmedCount(session.rows);
  return `${shortDay(session.date)} ${shortDate(session.date)}${time ? ` · ${time}` : ""} — ${session.rows.length} candidate${
    session.rows.length === 1 ? "" : "s"
  } · ${confirmed} confirmed`;
}

export function classHeaderTitle(session: InterviewSession): string {
  if (!session.date) return "Time to be scheduled";
  const time = shortTime(session.time);
  return `${shortDay(session.date)} ${shortDate(session.date)}${time ? ` · ${time}` : ""}`;
}

export function classHeaderCounts(session: InterviewSession): string {
  const booked = session.rows.length;
  const confirmed = classConfirmedCount(session.rows);
  return `${booked} booked · ${confirmed} confirmed`;
}

export function groupUpcomingClasses(
  candidates: Array<IecCandidate & { prior?: import("./iecPrior").PriorSummary | null }>,
  today: string,
): InterviewSession[] {
  return groupInterviewSessions(
    candidates.filter((candidate) => candidate.iecInterviewDate && candidate.iecInterviewDate >= today),
    today,
  ).filter((session) => Boolean(session.date && session.date >= today));
}

export function groupInterviewSessions(
  candidates: IecCandidate[],
  today: string,
  options: { newestFirst?: boolean } = {},
): InterviewSession[] {
  const groups = new Map<string, InterviewSession>();
  for (const candidate of candidates) {
    const stamp = interviewStamp(candidate);
    const key = `${stamp.date ?? "none"}T${stamp.time ?? ""}`;
    const current = groups.get(key) ?? {
      key,
      date: stamp.date,
      time: stamp.time,
      upcoming: Boolean(stamp.date && stamp.date >= today),
      rows: [],
    };
    current.rows.push(candidate);
    groups.set(key, current);
  }
  return [...groups.values()]
    .map((session) => ({
      ...session,
      rows: [...session.rows].sort((a, b) => candidateName(a).localeCompare(candidateName(b))),
    }))
    .sort((a, b) => {
      if (!a.date && b.date) return 1;
      if (a.date && !b.date) return -1;
      const date = (a.date ?? "").localeCompare(b.date ?? "");
      if (date !== 0) {
        if (a.upcoming !== b.upcoming) return a.upcoming ? -1 : 1;
        return options.newestFirst ? -date : date;
      }
      const time = (a.time ?? "").localeCompare(b.time ?? "");
      return options.newestFirst ? -time : time;
    });
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function interviewsCsv(
  candidates: IecCandidate[],
  recruiterName: (id: string) => string,
): string {
  const header = [
    "Name",
    "Number",
    "Interview Date",
    "Interview Time",
    "Confirmed?",
    "Reminder Texts Sent",
    "Notes",
    "Results",
    "Position",
    "Recruiter",
  ];
  const lines = [header.join(",")];
  for (const candidate of candidates) {
    const stamp = interviewStamp(candidate);
    lines.push(
      [
        candidateName(candidate),
        formatUsPhone(candidate.phone),
        stamp.date ?? "",
        stamp.time ?? "",
        confirmedLabel(candidate.confirmationStatus) || "",
        reminderTextsSent(candidate) ? "Y" : "N",
        candidate.notes,
        resultLabel(candidate.outcome),
        candidate.position,
        recruiterName(candidate.recruiterId),
      ]
        .map((value) => csvCell(value))
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}
