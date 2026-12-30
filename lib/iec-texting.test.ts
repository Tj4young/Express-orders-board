import assert from "node:assert/strict";
import test from "node:test";

import { createCandidate, createInitialIecState, parseCandidateInput } from "./iec";
import { DEFAULT_RECRUITERS } from "./defaults";
import {
  cronMessagesDue,
  eventMessagesDue,
  inQuietHours,
  parseReplyIntent,
  reminderDayWord,
} from "./iecTexting";
import { verifyWhippySignature } from "./whippyWebhook";
import { createHmac } from "crypto";

function candidate() {
  let n = 0;
  const clock = { now: new Date("2026-12-30T18:00:00.000Z"), id: () => `id-${++n}` };
  const input = parseCandidateInput(
    {
      firstName: "SAMPLE",
      lastName: "Jordan",
      phone: "4805550102",
      office: "mesa",
      positionType: "gen_csr",
      recruiterId: "rec_alex",
      expressInterviewDate: "2026-12-29",
      expressInterviewTime: "09:30",
      iecInterviewDate: "2026-12-31",
      iecInterviewTime: "10:00",
    },
    DEFAULT_RECRUITERS,
  );
  return createCandidate(createInitialIecState(clock.now), input, clock).candidate;
}

test("YES and NO replies parse, including yes! and confirm", () => {
  assert.equal(parseReplyIntent("YES"), "yes");
  assert.equal(parseReplyIntent("Y"), "yes");
  assert.equal(parseReplyIntent("yes!"), "yes");
  assert.equal(parseReplyIntent("Confirm"), "yes");
  assert.equal(parseReplyIntent("NO"), "no");
  assert.equal(parseReplyIntent("cancel"), "no");
  assert.equal(parseReplyIntent("running late"), "other");
});

test("quiet hours are outside 8 AM to 9 PM Arizona time", () => {
  assert.equal(inQuietHours(new Date("2026-12-30T14:59:00.000Z")), true); // 7:59 AM Phoenix
  assert.equal(inQuietHours(new Date("2026-12-30T15:00:00.000Z")), false); // 8:00 AM Phoenix
  assert.equal(inQuietHours(new Date("2026-12-31T03:59:00.000Z")), false); // 8:59 PM Phoenix
  assert.equal(inQuietHours(new Date("2026-12-31T04:00:00.000Z")), true); // 9:00 PM Phoenix
});

test("reminder day words use Today and Tomorrow in Phoenix dates", () => {
  assert.equal(reminderDayWord("2026-12-31", "2026-12-30"), "Tomorrow");
  assert.equal(reminderDayWord("2026-12-30", "2026-12-30"), "Today");
});

test("event triggers send each stage once and cron picks Phoenix reminder windows", () => {
  const row = candidate();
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

  const reminderMorning = new Date("2026-12-30T16:05:00.000Z"); // 9:05 AM Phoenix on Dec 30, interview Dec 31
  assert.deepEqual(cronMessagesDue(sent, reminderMorning), ["reminder"]);
  const already = {
    ...sent,
    messages: { ...sent.messages, reminder: { ...sent.messages.reminder, status: "sent" as const } },
  };
  assert.deepEqual(cronMessagesDue(already, reminderMorning), []);

  const hired = {
    ...already,
    outcome: "hired" as const,
    hireDetails: {
      startDate: "2026-12-31",
      startTime: "08:00",
      arriveBy: "7:45AM",
      hours: "M-F 8am-5pm",
      startContact: "Nicole",
      reportToLocation: "",
      reportToContact: "Nicole",
      payRate: "$18/hr",
      shift: "M-F 8am-5pm",
      notes: "",
    },
  };
  assert.deepEqual(cronMessagesDue(hired, reminderMorning), ["startReminder"]);
  const startMorning = new Date("2026-12-31T13:35:00.000Z"); // 6:35 AM Phoenix on start day
  assert.deepEqual(cronMessagesDue(hired, startMorning), ["startDayReminder"]);
});

test("Whippy webhook signatures verify against the raw body", () => {
  const body = '{"event":"message.created"}';
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", "test-key").update(`${timestamp}.${body}`).digest("base64").replace(/=+$/, "");
  assert.equal(verifyWhippySignature(body, `t=${timestamp},v1=${signature}`, "test-key"), true);
  assert.equal(verifyWhippySignature(body, `t=${timestamp},v1=${signature}`, "other-key"), false);
});
