import "server-only";

import { BoardError } from "./board";
import { candidateName, IEC_MANUAL_MESSAGE_KEYS } from "./iec";
import { readIecInfo } from "./iecInfoStore";
import { getIecRepository } from "./iecStore";
import { assertOneSegment, previewIecMessages } from "./iecTemplates";
import {
  automatedSendBlocked,
  cronMessagesDue,
  destinationPhone,
  eventMessagesDue,
  inQuietHours,
  nextPendingReplyStage,
  parseReplyIntent,
  textingEnabled,
} from "./iecTexting";
import type { IecCandidate, IecMessageKey } from "./iecTypes";
import { createWhippyClient, resolveWhippyFromPhone } from "./whippy";
import { getRepository } from "./store";
import { getMatchesRepository } from "./matchesStore";
import { isStopReply } from "./matches";

async function recruiterName(candidate: IecCandidate): Promise<string> {
  const board = await getRepository().read();
  return board.recruiters.find((person) => person.id === candidate.recruiterId)?.name ?? "";
}

function assertManualAllowed(candidate: IecCandidate, message: IecMessageKey) {
  if (message === "notSelected" && candidate.outcome !== "not_selected") {
    throw new BoardError("Mark the candidate Not selected before sending that text.");
  }
  if (message === "interviewNoShow" && candidate.outcome !== "no_show") {
    throw new BoardError("Mark the candidate No-show before sending that text.");
  }
}

export async function sendCandidateMessage(
  candidate: IecCandidate,
  message: IecMessageKey,
  options: { resend?: boolean; ignoreQuietHours?: boolean; automated?: boolean; yesTriggered?: boolean; now?: Date } = {},
): Promise<IecCandidate> {
  if (!textingEnabled()) throw new BoardError("IEC texting is off. Set IEC_TEXTING_ENABLED=true to send.", 409);
  if (await getMatchesRepository().isDoNotText(candidate.phone)) {
    if (options.automated === false) throw new BoardError("That candidate asked not to be texted.", 409);
    return candidate;
  }
  if (IEC_MANUAL_MESSAGE_KEYS.includes(message) && options.automated) return candidate;
  if (candidate.doNotText) throw new BoardError("That candidate asked not to be texted.", 409);
  const automated = options.automated !== false && !options.resend;
  if (automated && candidate.doNotAutoText) return candidate;
  assertManualAllowed(candidate, message);
  const current = candidate.messages[message];
  if (current.status === "sent" && !options.resend && !current.needsResend) return candidate;
  if (current.status === "sent" && current.needsResend && !options.resend) return candidate;

  const now = options.now ?? new Date();
  const repo = getIecRepository();
  if (automated && automatedSendBlocked(candidate, now, options.yesTriggered)) {
    const queued = await repo.recordSend(candidate.id, message, { status: "queued" });
    return queued.candidate;
  }
  if (!options.ignoreQuietHours && inQuietHours(now)) {
    const queued = await repo.recordSend(candidate.id, message, { status: "queued" });
    return queued.candidate;
  }

  const info = await readIecInfo();
  const name = candidateName(candidate);
  const previews = previewIecMessages(candidate, await recruiterName(candidate), info, now);
  const dest = destinationPhone(candidate.phone, name);
  let body = `${dest.prefix}${previews[message]}`;
  try {
    body = assertOneSegment(body);
    const client = createWhippyClient();
    const from = await resolveWhippyFromPhone(client);
    const sent = await client.sendSms({ from, to: dest.to, body });
    const saved = await repo.recordSend(candidate.id, message, {
      status: "sent",
      whippyMessageId: sent.id,
      automated,
    });
    return saved.candidate;
  } catch (error) {
    const messageText = error instanceof Error ? error.message : "The text didn't send.";
    if (!textingEnabled()) throw error;
    const saved = await repo.recordSend(candidate.id, message, { status: "failed", error: messageText });
    if (options.automated === false) throw error instanceof BoardError ? error : new BoardError(messageText);
    return saved.candidate;
  }
}

export async function sendDueEventMessages(before: IecCandidate | null, after: IecCandidate): Promise<IecCandidate> {
  if (!textingEnabled()) return after;
  if (after.doNotAutoText || after.doNotText) return after;
  let candidate = after;
  for (const message of eventMessagesDue(before, candidate)) {
    candidate = await sendCandidateMessage(candidate, message, { automated: true });
  }
  return candidate;
}

export async function runIecCron(now = new Date()): Promise<{ sent: number; queued: number; failed: number }> {
  const repo = getIecRepository();
  const state = await repo.read();
  let sent = 0;
  let queued = 0;
  let failed = 0;
  if (!textingEnabled()) return { sent, queued, failed };
  for (const candidate of state.candidates) {
    if (candidate.doNotAutoText || candidate.doNotText) continue;
    let current = candidate;
    for (const message of cronMessagesDue(current, now)) {
      current = await sendCandidateMessage(current, message, {
        ignoreQuietHours: true,
        automated: true,
        now,
        resend: false,
      });
      const status = current.messages[message].status;
      if (status === "sent") sent += 1;
      else if (status === "queued") queued += 1;
      else if (status === "failed") failed += 1;
    }
  }
  const { flushQueuedPipelineTexts } = await import("./iecBulkSend");
  await flushQueuedPipelineTexts(now);
  return { sent, queued, failed };
}

export async function handleInboundReply(fromPhone: string, text: string): Promise<IecCandidate | null> {
  const { handlePipelineInbound } = await import("./iecBulkSend");
  await handlePipelineInbound(fromPhone, text);
  const matches = getMatchesRepository();
  if (isStopReply(text)) {
    await matches.markDoNotText(fromPhone, text);
  }
  const repo = getIecRepository();
  const state = await repo.read();
  const digits = fromPhone.replace(/\D/g, "");
  const candidate = state.candidates.find((item) => item.phone.replace(/\D/g, "").endsWith(digits.slice(-10)));
  let updated: IecCandidate | null = null;
  if (candidate) {
    if (isStopReply(text)) {
      await repo.markDoNotText(candidate.phone);
      updated = candidate;
    } else if (candidate.doNotAutoText) {
      updated = await repo.applyReply(candidate.phone, text, "other", null);
    } else {
      const intent = parseReplyIntent(text);
      const stage = nextPendingReplyStage(candidate);
      updated = await repo.applyReply(candidate.phone, text, intent, stage);
    }
  }
  await matches.applyReply(fromPhone, text);
  return updated;
}
