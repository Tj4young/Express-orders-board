import "server-only";

import { BoardError } from "./board";
import { candidateName } from "./iec";
import {
  assertPipelineMessage,
  BULK_THROTTLE_MS,
  classifyPipelineReply,
  renderPipelineText,
  textedWithinDay,
} from "./iecBulkGuards";
import { filterPipeline, phoneOnStopList, pipelineName } from "./iecPipeline";
import { getPipelineRepository, getStopListStore } from "./iecPipelineStore";
import type { PipelinePerson, PipelineTab } from "./iecPipelineTypes";
import { getIecRepository } from "./iecStore";
import { destinationPhone, inQuietHours, textingEnabled, textingMode } from "./iecTexting";
import { createWhippyClient, resolveWhippyFromPhone } from "./whippy";

export type BulkRecipientPreview = {
  id: string;
  name: string;
  phone: string;
  skipReason: string | null;
};

export type BulkSendResult = {
  queued: boolean;
  sent: number;
  skipped: number;
  failed: number;
  recipients: Array<{ id: string; phone: string; status: string; reason: string }>;
};

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function previewBulkRecipients(options: {
  tab?: PipelineTab | "all";
  query?: string;
  now?: Date;
}): Promise<{ count: number; skipped: number; recipients: BulkRecipientPreview[] }> {
  const now = options.now ?? new Date();
  const pipeline = await getPipelineRepository().read();
  const stop = await getStopListStore().read();
  const people = filterPipeline(pipeline.people, { tab: options.tab ?? "all", query: options.query });
  const recipients = people.map((person) => ({
    id: person.id,
    name: pipelineName(person),
    phone: person.phone,
    skipReason: skipReason(person, stop, now),
  }));
  return {
    count: recipients.filter((item) => !item.skipReason).length,
    skipped: recipients.filter((item) => item.skipReason).length,
    recipients,
  };
}

function skipReason(person: PipelinePerson, stop: { phones: string[] }, now: Date): string | null {
  if (person.doNotAutoText) return "do not auto text";
  if (person.status === "do_not_text" || person.status === "moved" || person.replyClass === "stop") return "do-not-text";
  if (phoneOnStopList({ schemaVersion: 1, phones: stop.phones, updatedAt: "" }, person.phone)) return "STOP";
  if (textedWithinDay(person.lastTextedAt, now)) return "texted in the last 24 hours";
  return null;
}

export async function sendPipelineBulk(options: {
  body: string;
  tab?: PipelineTab | "all";
  query?: string;
  recipientIds?: string[];
  now?: Date;
  throttleMs?: number;
  ignoreQuietHours?: boolean;
}): Promise<BulkSendResult> {
  if (!textingEnabled()) throw new BoardError("IEC texting is off. Set IEC_TEXTING_ENABLED=true to send.", 409);
  const now = options.now ?? new Date();
  const template = options.body.trim();
  if (!template) throw new BoardError("Write the text first.");
  assertPipelineMessage(renderPipelineText(template, "Sample"));
  assertPipelineMessage(renderPipelineText(template, ""));

  const repo = getPipelineRepository();
  const pipeline = await repo.read();
  const stop = await getStopListStore().read();
  const pool = options.recipientIds?.length
    ? pipeline.people.filter((person) => options.recipientIds?.includes(person.id))
    : filterPipeline(pipeline.people, { tab: options.tab ?? "all", query: options.query });

  if (!options.ignoreQuietHours && inQuietHours(now)) {
    await repo.setQueued({
      id: `queued-${now.getTime()}`,
      body: template,
      recipientIds: pool.map((person) => person.id),
      createdAt: now.toISOString(),
    });
    for (const person of pool) {
      await repo.recordText(person.id, {
        body: renderPipelineText(template, person.firstName),
        status: "queued",
        reason: "quiet hours",
      });
    }
    return {
      queued: true,
      sent: 0,
      skipped: 0,
      failed: 0,
      recipients: pool.map((person) => ({ id: person.id, phone: person.phone, status: "queued", reason: "quiet hours" })),
    };
  }

  const client = createWhippyClient();
  const from = await resolveWhippyFromPhone(client);
  const throttle = options.throttleMs ?? BULK_THROTTLE_MS;
  const recipients: BulkSendResult["recipients"] = [];
  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const person of pool) {
    const reason = skipReason(person, stop, now);
    const body = renderPipelineText(template, person.firstName);
    if (reason) {
      skipped += 1;
      await repo.recordText(person.id, { body, status: "skipped", reason });
      recipients.push({ id: person.id, phone: person.phone, status: "skipped", reason });
      continue;
    }
    try {
      assertPipelineMessage(body);
      const dest = destinationPhone(person.phone, pipelineName(person) || candidateName({ firstName: person.firstName, lastName: person.lastName }));
      const payload = `${dest.prefix}${body}`;
      const result = await client.sendSms({ from, to: dest.to, body: payload });
      await repo.recordText(person.id, { body: payload, status: "sent", reason: textingMode(), whippyMessageId: result.id });
      sent += 1;
      recipients.push({ id: person.id, phone: person.phone, status: "sent", reason: textingMode() });
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : "The text didn't send.";
      await repo.recordText(person.id, { body, status: "failed", reason: message });
      recipients.push({ id: person.id, phone: person.phone, status: "failed", reason: message });
    }
    if (throttle > 0) await delay(throttle);
  }

  await repo.setQueued(null);
  return { queued: false, sent, skipped, failed, recipients };
}

export async function flushQueuedPipelineTexts(now = new Date()): Promise<BulkSendResult | null> {
  if (!textingEnabled() || inQuietHours(now)) return null;
  const repo = getPipelineRepository();
  const state = await repo.read();
  if (!state.queuedBulk) return null;
  return sendPipelineBulk({
    body: state.queuedBulk.body,
    recipientIds: state.queuedBulk.recipientIds,
    now,
    ignoreQuietHours: true,
  });
}

export async function handlePipelineInbound(fromPhone: string, text: string): Promise<PipelinePerson | null> {
  const digits = fromPhone.replace(/\D/g, "").slice(-10);
  const repo = getPipelineRepository();
  const state = await repo.read();
  const person = state.people.find((item) => item.phone.replace(/\D/g, "").endsWith(digits));
  const replyClass = classifyPipelineReply(text);
  if (replyClass === "stop") {
    const phone = person?.phone ?? (digits.length === 10 ? `+1${digits}` : fromPhone);
    await getStopListStore().add(phone);
    await getIecRepository().markDoNotText(phone);
    if (person) {
      await repo.update(person.id, { status: "do_not_text" });
    }
  }
  if (!person) return null;
  return repo.applyReply(person.phone, text, replyClass === "other" ? "other" : replyClass);
}
