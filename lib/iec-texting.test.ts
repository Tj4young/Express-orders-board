import assert from "node:assert/strict";
import test from "node:test";

import { createCandidate, createInitialIecState, parseCandidateInput } from "./iec";
import { DEFAULT_RECRUITERS } from "./defaults";
import {
  automatedSendBlocked,
  cronMessagesDue,
  eventMessagesDue,
  inQuietHours,
  parseReplyIntent,
} from "./iecTexting";
import { assertOneSegment, gsm7Length, IEC_MESSAGE_KEYS, previewIecMessages } from "./iecTemplates";
import { verifyWhippySignature } from "./whippyWebhook";
import { createHmac } from "crypto";

function sample(firstName = "Christopher") {
  let n = 0;
  const clock = { now: new Date("2026-12-30T18:00:00.000Z"), id: () => `id-${++n}` };
  const input = parseCandidateInput(
    {
      firstName,
      lastName: "Sample",
      phone: "4805550102",
      office: "mesa",
      positionType: "financial_aid",
      recruiterId: "rec_alex",
      expressInterviewDate: "2026-09-30",
      expressInterviewTime: "14:30",
      iecInterviewDate: "2026-10-01",
      iecInterviewTime: "14:30",
    },
    DEFAULT_RECRUITERS,
  );
  return createCandidate(createInitialIecState(clock.now), input, clock).candidate;
}

test("YES and NO replies parse, including yes! and confirm", () => {
  assert.equal(parseReplyIntent("YES"), "yes");
  assert.equal(parseReplyIntent("yes!"), "yes");
  assert.equal(parseReplyIntent("Confirm"), "yes");
  assert.equal(parseReplyIntent("cancel"), "no");
  assert.equal(parseReplyIntent("running late"), "other");
});

test("quiet hours are outside 8 AM to 9 PM Arizona time", () => {
  assert.equal(inQuietHours(new Date("2026-12-30T14:59:00.000Z")), true);
  assert.equal(inQuietHours(new Date("2026-12-30T15:00:00.000Z")), false);
  assert.equal(inQuietHours(new Date("2026-12-31T04:00:00.000Z")), true);
});

test("every IEC text stays in one GSM-7 segment and never asks the candidate to call the office", () => {
  const row = {
    ...sample("Christopher"),
    hireDetails: {
      startDate: "2026-10-05",
      startTime: "08:00",
      arriveBy: "7:45AM",
      hours: "M-F",
      startContact: "Brittney",
      reportToLocation: "",
      reportToContact: "Brittney",
      payRate: "$18/hr",
      shift: "M-F",
      notes: "",
    },
  };
  const previews = previewIecMessages(row);
  for (const key of IEC_MESSAGE_KEYS) {
    const text = previews[key];
    const length = gsm7Length(text);
    assert.ok(length != null && length <= 160, `${key} is ${length}: ${text}`);
    assert.doesNotMatch(text, /call the office/i);
    assert.doesNotMatch(text, /\+?\d[\d\s().-]{8,}\d/);
    assert.equal(assertOneSegment(text), text);
    if (key === "expressConfirmation" || key === "iecConfirmation" || key === "hireConfirmation") {
      assert.match(text, /2026/);
    }
  }
  assert.match(previews.expressConfirmation, /Wed Sep 30, 2026/);
  assert.match(previews.iecConfirmation, /Thu Oct 1, 2026/);
  assert.equal(previewIecMessages({ ...row, firstName: "" }).expressConfirmation.startsWith("Hi there,"), true);
});

test("event triggers send each stage once and cron uses the new Arizona reminder windows", () => {
  const row = sample("Jordan");
  assert.deepEqual(eventMessagesDue(null, row), ["expressConfirmation", "iecConfirmation"]);
  const sent = {
    ...row,
    messages: {
      ...row.messages,
      expressConfirmation: { ...row.messages.expressConfirmation, status: "sent" as const },
      iecConfirmation: { ...row.messages.iecConfirmation, status: "sent" as const },
    },
  };
  assert.deepEqual(eventMessagesDue(row, sent), []);

  const eveningBefore = new Date("2026-10-01T00:05:00.000Z"); // 5:05 PM Phoenix Sep 30, interview Oct 1
  assert.deepEqual(cronMessagesDue(sent, eveningBefore), ["reminder"]);
  const confirmed = { ...sent, confirmationStatus: "confirmed" as const };
  assert.deepEqual(cronMessagesDue(confirmed, eveningBefore), []);

  const morningOf = new Date("2026-10-01T15:05:00.000Z"); // 8:05 AM Phoenix Oct 1
  assert.deepEqual(cronMessagesDue(sent, morningOf), ["reminderMorning"]);
  assert.deepEqual(cronMessagesDue(confirmed, morningOf), []);

  const hired = {
    ...sent,
    outcome: "hired" as const,
    startConfirmed: false,
    hireDetails: {
      startDate: "2026-10-05",
      startTime: "08:00",
      arriveBy: "7:45AM",
      hours: "M-F",
      startContact: "Brittney",
      reportToLocation: "",
      reportToContact: "Brittney",
      payRate: "$18/hr",
      shift: "M-F",
      notes: "",
    },
  };
  const sundayEvening = new Date("2026-10-05T00:05:00.000Z"); // 5:05 PM Phoenix Oct 4, start Oct 5
  assert.deepEqual(cronMessagesDue(hired, sundayEvening), ["startReminder"]);
  const startMorning = new Date("2026-10-05T13:35:00.000Z"); // 6:35 AM Phoenix
  const reminded = {
    ...hired,
    messages: { ...hired.messages, startReminder: { ...hired.messages.startReminder, status: "sent" as const } },
  };
  assert.deepEqual(cronMessagesDue(reminded, startMorning), ["startDayReminder"]);
  assert.deepEqual(cronMessagesDue({ ...reminded, startConfirmed: true }, startMorning), []);
});

test("automated texts wait 4 hours unless the send is YES-triggered", () => {
  const row = { ...sample("Jordan"), lastAutomatedAt: "2026-10-01T16:00:00.000Z" };
  assert.equal(automatedSendBlocked(row, new Date("2026-10-01T18:00:00.000Z")), true);
  assert.equal(automatedSendBlocked(row, new Date("2026-10-01T20:01:00.000Z")), false);
  assert.equal(automatedSendBlocked(row, new Date("2026-10-01T18:00:00.000Z"), true), false);
});

test("Whippy webhook signatures verify against the raw body", () => {
  const body = '{"event":"message.created"}';
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", "test-key").update(`${timestamp}.${body}`).digest("base64").replace(/=+$/, "");
  assert.equal(verifyWhippySignature(body, `t=${timestamp},v1=${signature}`, "test-key"), true);
  assert.equal(verifyWhippySignature(body, `t=${timestamp},v1=${signature}`, "other-key"), false);
});
