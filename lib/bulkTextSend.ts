import "server-only";

import { BoardError } from "./board";
import {
  bulkMessageIssue,
  firstNameFromFullName,
  parseSenderName,
  previewBulkMessage,
  renderBulkTemplate,
  skipReasonForPerson,
  TEXTING_NOT_SET_UP,
  type BulkRecipientPreview,
  type BulkSkip,
  type BulkTextList,
  type BulkTextPerson,
} from "./bulkText";
import { formatUsPhone } from "./iec";
import { phoneOnStopList } from "./iecPipeline";
import { getStopListStore } from "./iecPipelineStore";
import { getIecRepository } from "./iecStore";
import { inQuietHours } from "./iecTexting";
import { getInquiryRepository } from "./inquiryStore";
import { findPersonByPhone } from "./matches";
import { getMatchesRepository } from "./matchesStore";
import { iecSelectedTextingOn } from "./iecSelectedText";
import { officeBulkDestination, officeBulkTextingStatus } from "./officeTexting";
import { officeWhippyConfig, requireOfficeWhippy } from "./officeWhippy";
import { isOpenOrder } from "./status";
import { getRepository } from "./store";
import type { OfficeId } from "./types";
import { createWhippyClient, resolveWhippyFromPhone } from "./whippy";
import { splitApplicantName } from "./zipApplicants";
import { getZipRepository } from "./zipStore";

const THROTTLE_MS = 250;

function bulkTextingStatus(office: import("./types").OfficeId, list: BulkTextList) {
  if (list === "iec") {
    if (!iecSelectedTextingOn()) return { ready: false, reason: "IEC texting is off" };
    const whippy = officeWhippyConfig("mesa");
    if (!whippy.apiKey || !whippy.channelId) return { ready: false, reason: TEXTING_NOT_SET_UP };
    return { ready: true, reason: "" };
  }
  return officeBulkTextingStatus(office);
}

export type BulkPreviewResult = {
  ready: boolean;
  reason: string;
  count: number;
  skipped: BulkSkip[];
  recipients: BulkRecipientPreview[];
};

export type BulkSendResult = {
  sent: number;
  skipped: BulkSkip[];
  failed: BulkSkip[];
  results: Array<{ id: string; name: string; phone: string; status: "sent" | "skipped" | "failed"; reason?: string }>;
};

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function personName(person: BulkTextPerson): string {
  return person.name.trim() || formatUsPhone(person.phone);
}

async function optedOutPhones(): Promise<Set<string>> {
  const keys = new Set<string>();
  const add = (phone: string) => {
    const digits = phone.replace(/\D/g, "").slice(-10);
    if (digits) keys.add(digits);
  };
  const matches = await getMatchesRepository().read();
  for (const record of Object.values(matches.doNotText)) add(record.phone);
  const stop = await getStopListStore().read();
  for (const phone of stop.phones) add(phone);
  try {
    const iec = await getIecRepository().read();
    for (const candidate of iec.candidates) {
      if (candidate.doNotText) add(candidate.phone);
    }
  } catch {
    // IEC storage may be empty; skip that source.
  }
  return keys;
}

function isOptedOut(phone: string, opted: Set<string>, extra: boolean): boolean {
  if (extra) return true;
  return opted.has(phone.replace(/\D/g, "").slice(-10));
}

async function loadPeople(input: {
  office: OfficeId;
  list: BulkTextList;
  ids: string[];
  orderId?: string;
}): Promise<{ people: BulkTextPerson[]; position: string }> {
  if (input.list === "zip") {
    const state = await getZipRepository(input.office).read();
    const wanted = new Set(input.ids);
    const people = state.applicants
      .filter((applicant) => wanted.has(applicant.id))
      .map((applicant) => {
        if (applicant.office !== input.office) throw new BoardError("That applicant belongs to the other office.", 409);
        return {
          id: applicant.id,
          name: applicant.name,
          firstName: splitApplicantName(applicant.name).firstName,
          phone: applicant.phone,
          lastTextedAt: applicant.lastTextedAt,
          lastOutboundText: applicant.lastOutboundText,
          lastTextedBy: applicant.lastTextedBy,
          doNotText: applicant.doNotText,
        } satisfies BulkTextPerson;
      });
    return { people, position: "" };
  }

  if (input.list === "inquiries") {
    const state = await getInquiryRepository(input.office).read();
    const wanted = new Set(input.ids);
    const people = state.inquiries
      .filter((inquiry) => wanted.has(inquiry.id) && inquiry.status === "open")
      .map((inquiry) => {
        if (inquiry.office !== input.office) throw new BoardError("That inquiry belongs to the other office.", 409);
        return {
          id: inquiry.id,
          name: `${inquiry.firstName} ${inquiry.lastName}`.trim(),
          firstName: inquiry.firstName,
          phone: inquiry.phone,
          lastTextedAt: inquiry.lastTextedAt,
          lastOutboundText: inquiry.lastOutboundText,
          lastTextedBy: inquiry.lastTextedBy,
          doNotText: inquiry.doNotText,
        } satisfies BulkTextPerson;
      });
    return { people, position: "" };
  }

  if (input.list === "iec") {
    if (input.office !== "mesa") throw new BoardError("IEC texts stay on Mesa.", 409);
    const state = await getIecRepository().read();
    const wanted = new Set(input.ids);
    const people = state.candidates
      .filter((candidate) => wanted.has(candidate.id) && candidate.office === "mesa")
      .map((candidate) => ({
        id: candidate.id,
        name: `${candidate.firstName} ${candidate.lastName}`.trim(),
        firstName: candidate.firstName,
        phone: candidate.phone,
        lastTextedAt: null,
        lastOutboundText: null,
        lastTextedBy: null,
        doNotText: candidate.doNotText,
      } satisfies BulkTextPerson));
    return { people, position: "" };
  }

  const orderId = input.orderId?.trim() ?? "";
  if (!orderId) throw new BoardError("Choose an order.");
  const board = await getRepository().read();
  const order = board.orders.find((item) => item.id === orderId);
  if (!order) throw new BoardError("That order is not on the board.", 404);
  if (order.office !== input.office) throw new BoardError("That match list belongs to the other office.", 409);
  if (!isOpenOrder(order)) throw new BoardError("That order is filled or closed.", 409);
  const list = await getMatchesRepository().getList(orderId);
  if (!list) throw new BoardError("That order has no match list.", 404);
  const people = input.ids.flatMap((id) => {
    const person = findPersonByPhone(list, id) ?? list.candidates.find((row) => row.phone === id);
    if (!person) return [];
    return [
      {
        id: person.phone,
        name: `${person.firstName} ${person.lastName}`.trim() || "Candidate",
        firstName: person.firstName,
        phone: person.phone,
        lastTextedAt: person.lastTextedAt || person.textedAt,
        lastOutboundText: person.lastOutboundText,
        lastTextedBy: person.lastTextedBy,
        doNotText: false,
        recentlyTexted: person.recentlyTexted && !person.lastTextedAt && !person.textedAt,
      } satisfies BulkTextPerson,
    ];
  });
  return { people, position: order.position };
}

async function classify(
  people: BulkTextPerson[],
  overrideRecent: boolean,
  now: Date,
): Promise<{ recipients: BulkRecipientPreview[]; skipped: BulkSkip[] }> {
  const opted = await optedOutPhones();
  const stop = await getStopListStore().read();
  const recipients: BulkRecipientPreview[] = [];
  const skipped: BulkSkip[] = [];
  for (const person of people) {
    const optedOut = isOptedOut(person.phone, opted, person.doNotText) || phoneOnStopList(stop, person.phone);
    const skipReason = skipReasonForPerson(person, { optedOut, overrideRecent, now });
    const row = {
      id: person.id,
      name: personName(person),
      phone: person.phone,
      firstName: person.firstName || firstNameFromFullName(person.name),
      skipReason,
    };
    recipients.push(row);
    if (skipReason) skipped.push({ id: person.id, name: row.name, phone: person.phone, reason: skipReason });
  }
  return { recipients, skipped };
}

export async function previewBulkText(input: {
  office: OfficeId;
  list: BulkTextList;
  ids: string[];
  orderId?: string;
  overrideRecent?: boolean;
  now?: Date;
}): Promise<BulkPreviewResult> {
  if (input.ids.length === 0) throw new BoardError("Select at least one person.");
  const status = bulkTextingStatus(input.office, input.list);
  const now = input.now ?? new Date();
  const { people } = await loadPeople(input);
  if (people.length === 0) throw new BoardError("None of those people are on this office's list.", 404);
  const { recipients, skipped } = await classify(people, input.overrideRecent === true, now);
  return {
    ready: status.ready,
    reason: status.reason,
    count: recipients.filter((item) => !item.skipReason).length,
    skipped,
    recipients,
  };
}

async function recordSend(input: {
  office: OfficeId;
  list: BulkTextList;
  id: string;
  orderId?: string;
  body: string;
  senderName: string;
  now: Date;
}): Promise<void> {
  if (input.list === "zip") {
    await getZipRepository(input.office).recordText(input.id, { body: input.body, senderName: input.senderName });
    return;
  }
  if (input.list === "inquiries") {
    await getInquiryRepository(input.office).recordText(input.id, { body: input.body, senderName: input.senderName });
    return;
  }
  if (input.list === "iec") return;
  await getMatchesRepository().recordSend(input.orderId ?? "", input.id, input.body, input.now, input.senderName);
}

export async function sendBulkTexts(input: {
  office: OfficeId;
  list: BulkTextList;
  ids: string[];
  orderId?: string;
  body: string;
  senderName: string;
  overrideRecent?: boolean;
  confirm?: boolean;
  now?: Date;
  throttleMs?: number;
}): Promise<BulkSendResult> {
  if (input.confirm !== true) throw new BoardError("Confirm the send before any text goes out.");
  const senderName = parseSenderName(input.senderName);
  if (!senderName) throw new BoardError("Enter your name before sending.");
  const status = bulkTextingStatus(input.office, input.list);
  if (!status.ready) throw new BoardError(status.reason || TEXTING_NOT_SET_UP, 409);
  const now = input.now ?? new Date();
  if (inQuietHours(now)) throw new BoardError("Texts go out from 8 AM to 9 PM Arizona time.", 409);

  const template = input.body.trim();
  const sampleIssue = bulkMessageIssue(renderBulkTemplate(template, "Sample", { office: input.office }));
  if (sampleIssue) throw new BoardError(sampleIssue);
  const blankIssue = bulkMessageIssue(renderBulkTemplate(template, "", { office: input.office }));
  if (blankIssue) throw new BoardError(blankIssue);

  const { people, position } = await loadPeople(input);
  if (people.length === 0) throw new BoardError("None of those people are on this office's list.", 404);
  const { recipients } = await classify(people, input.overrideRecent === true, now);
  const whippy = requireOfficeWhippy(input.office);
  const client = createWhippyClient(whippy.apiKey);
  const from = await resolveWhippyFromPhone(client, whippy.channelId);
  const throttle = input.throttleMs ?? THROTTLE_MS;

  const skipped: BulkSkip[] = [];
  const failed: BulkSkip[] = [];
  const results: BulkSendResult["results"] = [];
  let sent = 0;

  for (const recipient of recipients) {
    if (recipient.skipReason) {
      skipped.push({ id: recipient.id, name: recipient.name, phone: recipient.phone, reason: recipient.skipReason });
      results.push({
        id: recipient.id,
        name: recipient.name,
        phone: recipient.phone,
        status: "skipped",
        reason: recipient.skipReason,
      });
      continue;
    }
    const rendered = previewBulkMessage(template, recipient.firstName, { office: input.office, position });
    if (rendered.error) {
      failed.push({ id: recipient.id, name: recipient.name, phone: recipient.phone, reason: rendered.error });
      results.push({ id: recipient.id, name: recipient.name, phone: recipient.phone, status: "failed", reason: rendered.error });
      continue;
    }
    try {
      const dest = officeBulkDestination(recipient.phone, recipient.name);
      const payload = `${dest.prefix}${rendered.body}`;
      await client.sendSms({ from, to: dest.to, body: payload });
      await recordSend({
        office: input.office,
        list: input.list,
        id: recipient.id,
        orderId: input.orderId,
        body: rendered.body,
        senderName,
        now,
      });
      sent += 1;
      results.push({ id: recipient.id, name: recipient.name, phone: recipient.phone, status: "sent" });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "The text didn't send.";
      failed.push({ id: recipient.id, name: recipient.name, phone: recipient.phone, reason });
      results.push({ id: recipient.id, name: recipient.name, phone: recipient.phone, status: "failed", reason });
    }
    if (throttle > 0) await delay(throttle);
  }

  return { sent, skipped, failed, results };
}
