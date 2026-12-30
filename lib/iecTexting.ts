import { addDays, formatPhoenixISODate } from "./time";
import type { IecCandidate, IecMessageKey } from "./iecTypes";

export type TextingMode = "off" | "test" | "live";

export function textingEnabled(): boolean {
  return process.env.IEC_TEXTING_ENABLED?.trim().toLowerCase() === "true";
}

export function textingMode(): TextingMode {
  if (!textingEnabled()) return "off";
  if (process.env.IEC_TEST_PHONE?.trim()) return "test";
  return "live";
}

export function phoenixHourMinute(now: Date): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Phoenix",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  return {
    hour: Number(parts.find((part) => part.type === "hour")?.value ?? "0"),
    minute: Number(parts.find((part) => part.type === "minute")?.value ?? "0"),
  };
}

/** Event-triggered texts go out from 8:00 AM up to but not including 9:00 PM Arizona time. */
export function inQuietHours(now: Date): boolean {
  const { hour } = phoenixHourMinute(now);
  return hour < 8 || hour >= 21;
}

export function reminderDayWord(interviewDate: string | null, today: string): string {
  if (!interviewDate) return "—";
  if (interviewDate === today) return "Today";
  if (interviewDate === addDays(today, 1)) return "Tomorrow";
  return interviewDate;
}

export function parseReplyIntent(text: string): "yes" | "no" | "other" {
  const normalized = text.trim().toLowerCase().replace(/[^a-z]/g, "");
  if (["yes", "y", "confirm", "confirmed"].includes(normalized)) return "yes";
  if (["no", "n", "cancel", "cancelled", "canceled"].includes(normalized)) return "no";
  return "other";
}

export function destinationPhone(candidatePhone: string, candidateName: string): { to: string; prefix: string } {
  const test = process.env.IEC_TEST_PHONE?.trim() ?? "";
  if (!test) return { to: candidatePhone, prefix: "" };
  return { to: test, prefix: `[TEST for ${candidateName}] ` };
}

export function eventMessagesDue(
  before: IecCandidate | null,
  after: IecCandidate,
): IecMessageKey[] {
  const due: IecMessageKey[] = [];
  if (after.expressInterviewDate && after.expressInterviewTime && after.messages.expressConfirmation.status !== "sent") {
    due.push("expressConfirmation");
  }
  const iecReady = Boolean(after.iecInterviewDate && after.iecInterviewTime);
  const iecChanged =
    Boolean(before) &&
    (before?.iecInterviewDate !== after.iecInterviewDate || before?.iecInterviewTime !== after.iecInterviewTime);
  if (iecReady && after.messages.iecConfirmation.status !== "sent") due.push("iecConfirmation");
  if (iecReady && iecChanged && after.messages.iecConfirmation.status === "sent") {
    // Date changed after a send: staff must hit Resend. Do not auto-send again.
  }
  if (
    after.outcome === "hired" &&
    after.hireDetails?.startDate &&
    after.hireDetails?.startTime &&
    after.messages.hireConfirmation.status !== "sent"
  ) {
    due.push("hireConfirmation");
  }
  return due;
}

export function cronMessagesDue(candidate: IecCandidate, now: Date): IecMessageKey[] {
  const today = formatPhoenixISODate(now);
  const { hour, minute } = phoenixHourMinute(now);
  const due: IecMessageKey[] = [];
  const queued = (Object.keys(candidate.messages) as IecMessageKey[]).filter(
    (key) => candidate.messages[key].status === "queued",
  );
  if (hour > 8 || (hour === 8 && minute >= 0)) due.push(...queued);

  if (hour === 6 && minute >= 30 && minute < 45) {
    if (
      candidate.outcome === "hired" &&
      candidate.hireDetails?.startDate === today &&
      candidate.messages.startDayReminder.status !== "sent"
    ) {
      due.push("startDayReminder");
    }
  }

  if (hour === 9 && minute < 15) {
    const tomorrow = addDays(today, 1);
    if (
      candidate.iecInterviewDate === tomorrow &&
      candidate.outcome === "pending" &&
      candidate.confirmationStatus !== "declined" &&
      candidate.messages.reminder.status !== "sent"
    ) {
      due.push("reminder");
    }
    if (
      candidate.outcome === "hired" &&
      candidate.hireDetails?.startDate === tomorrow &&
      candidate.messages.startReminder.status !== "sent"
    ) {
      due.push("startReminder");
    }
  }
  return [...new Set(due)];
}

export function nextPendingReplyStage(candidate: IecCandidate): "interview" | "hire" | null {
  if (candidate.messages.hireConfirmation.status === "sent" && !candidate.startConfirmed) return "hire";
  if (
    candidate.messages.iecConfirmation.status === "sent" ||
    candidate.messages.reminder.status === "sent" ||
    candidate.messages.expressConfirmation.status === "sent"
  ) {
    if (candidate.confirmationStatus === "pending") return "interview";
  }
  return candidate.confirmationStatus === "pending" ? "interview" : null;
}
