import { addDays, formatPhoenixISODate } from "./time";
import type { IecCandidate, IecMessageKey } from "./iecTypes";

export type TextingMode = "off" | "test" | "live";

export const AUTO_SEND_GAP_MS = 4 * 60 * 60 * 1000;

export function textingEnabled(): boolean {
  const mode = process.env.TEXTING_MODE?.trim().toLowerCase() ?? "";
  if (mode === "off") return false;
  if (mode === "test" || mode === "live") return true;
  return process.env.IEC_TEXTING_ENABLED?.trim().toLowerCase() === "true";
}

export function textingMode(): TextingMode {
  const mode = process.env.TEXTING_MODE?.trim().toLowerCase() ?? "";
  if (mode === "off" || mode === "test" || mode === "live") return mode;
  if (!textingEnabled()) return "off";
  if (process.env.TEST_PHONE?.trim() || process.env.IEC_TEST_PHONE?.trim()) return "test";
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

export function phoenixWeekday(now: Date): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/Phoenix", weekday: "short" }).format(now);
}

/** Event-triggered texts go out from 8:00 AM up to but not including 9:00 PM Arizona time. */
export function inQuietHours(now: Date): boolean {
  const { hour } = phoenixHourMinute(now);
  return hour < 8 || hour >= 21;
}

export function parseReplyIntent(text: string): "yes" | "no" | "other" {
  const normalized = text.trim().toLowerCase().replace(/[^a-z]/g, "");
  if (["yes", "y", "confirm", "confirmed"].includes(normalized)) return "yes";
  if (["no", "n", "cancel", "cancelled", "canceled"].includes(normalized)) return "no";
  return "other";
}

export function destinationPhone(candidatePhone: string, candidateName: string): { to: string; prefix: string } {
  const test = process.env.TEST_PHONE?.trim() || process.env.IEC_TEST_PHONE?.trim() || "";
  if (!test || textingMode() !== "test") return { to: candidatePhone, prefix: "" };
  return { to: test, prefix: `[TEST for ${candidateName}] ` };
}

export function automatedSendBlocked(candidate: IecCandidate, now: Date, yesTriggered = false): boolean {
  if (yesTriggered) return false;
  if (!candidate.lastAutomatedAt) return false;
  return now.getTime() - Date.parse(candidate.lastAutomatedAt) < AUTO_SEND_GAP_MS;
}

export function eventMessagesDue(before: IecCandidate | null, after: IecCandidate): IecMessageKey[] {
  const due: IecMessageKey[] = [];
  void before;
  if (after.doNotAutoText || after.doNotText) return due;
  if (
    after.expressInterviewDate &&
    after.expressInterviewTime &&
    after.messages.expressConfirmation.status !== "sent" &&
    after.messages.expressConfirmation.status !== "skipped"
  ) {
    due.push("expressConfirmation");
  }
  const iecReady = Boolean(after.iecInterviewDate && after.iecInterviewTime);
  if (iecReady && after.messages.iecConfirmation.status !== "sent" && after.messages.iecConfirmation.status !== "skipped") {
    due.push("iecConfirmation");
  }
  if (
    after.outcome === "hired" &&
    after.hireDetails?.startDate &&
    after.hireDetails?.startTime &&
    after.messages.hireConfirmation.status !== "sent" &&
    after.messages.hireConfirmation.status !== "skipped"
  ) {
    due.push("hireConfirmation");
  }
  return due;
}

export function cronMessagesDue(candidate: IecCandidate, now: Date): IecMessageKey[] {
  if (candidate.doNotAutoText || candidate.doNotText) return [];
  const today = formatPhoenixISODate(now);
  const tomorrow = addDays(today, 1);
  const { hour, minute } = phoenixHourMinute(now);
  const due: IecMessageKey[] = [];
  const queued = (Object.keys(candidate.messages) as IecMessageKey[]).filter(
    (key) => candidate.messages[key]?.status === "queued",
  );
  if (hour >= 8 && hour < 21) due.push(...queued);

  const interviewOpen =
    candidate.outcome === "pending" && candidate.confirmationStatus !== "declined" && candidate.confirmationStatus !== "confirmed";

  if (hour === 17 && minute < 15) {
    if (candidate.iecInterviewDate === tomorrow && interviewOpen && candidate.messages.reminder.status !== "sent" && candidate.messages.reminder.status !== "skipped") {
      due.push("reminder");
    }
    if (
      candidate.outcome === "hired" &&
      candidate.hireDetails?.startDate === tomorrow &&
      !candidate.startConfirmed &&
      candidate.messages.startReminder.status !== "sent" &&
      candidate.messages.startReminder.status !== "skipped"
    ) {
      due.push("startReminder");
    }
  }

  if (hour === 8 && minute < 15) {
    if (candidate.iecInterviewDate === today && interviewOpen && candidate.messages.reminderMorning.status !== "sent" && candidate.messages.reminderMorning.status !== "skipped") {
      due.push("reminderMorning");
    }
  }

  if (hour === 6 && minute >= 30 && minute < 45) {
    if (
      candidate.outcome === "hired" &&
      candidate.hireDetails?.startDate === today &&
      !candidate.startConfirmed &&
      candidate.messages.startReminder.status === "sent" &&
      candidate.messages.startDayReminder.status !== "sent" &&
      candidate.messages.startDayReminder.status !== "skipped"
    ) {
      due.push("startDayReminder");
    }
  }

  return [...new Set(due)];
}

export function nextPendingReplyStage(candidate: IecCandidate): "interview" | "hire" | null {
  if (
    (candidate.messages.hireConfirmation.status === "sent" || candidate.messages.startReminder.status === "sent") &&
    !candidate.startConfirmed
  ) {
    return "hire";
  }
  if (candidate.confirmationStatus === "pending") return "interview";
  return null;
}
