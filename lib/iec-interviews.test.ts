import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_RECRUITERS } from "./defaults";
import { createCandidate, createInitialIecState, parseCandidateInput } from "./iec";
import { groupInterviewSessions, interviewsCsv, reminderTextsSent, resultLabel, sessionTitle } from "./iecInterviews";
import { personSubmitReady } from "./personIdentity";
import { previewAssistantPipelineImport } from "./iecImport";

function candidate(overrides: Record<string, unknown> = {}) {
  let n = 0;
  const clock = { now: new Date("2026-12-30T18:00:00.000Z"), id: () => `id-${++n}` };
  const input = parseCandidateInput(
    {
      firstName: "Riley",
      lastName: "",
      phone: "4805550144",
      office: "mesa",
      positionType: "admissions",
      recruiterId: "rec_alex",
      iecInterviewDate: "2026-12-31",
      iecInterviewTime: "10:00",
      ...overrides,
    },
    DEFAULT_RECRUITERS,
  );
  return createCandidate(createInitialIecState(clock.now), input, clock).candidate;
}

test("first name and a valid US phone are required to submit a person", () => {
  assert.equal(personSubmitReady("Riley", "4805550144"), true);
  assert.equal(personSubmitReady("", "4805550144"), false);
  assert.equal(personSubmitReady("Riley", "555-0101"), false);
  const parsed = parseCandidateInput(
    {
      firstName: "Riley",
      lastName: "",
      phone: "4805550144",
      office: "mesa",
      positionType: "admissions",
      recruiterId: "rec_alex",
    },
    DEFAULT_RECRUITERS,
  );
  assert.equal(parsed.lastName, "");
});

test("interview sessions group by date and time and export the sheet columns", () => {
  const first = candidate();
  const second = { ...candidate({ firstName: "Casey", phone: "4805550145" }), confirmationStatus: "confirmed" as const };
  const sessions = groupInterviewSessions([first, second], "2026-12-30");
  assert.equal(sessions.length, 1);
  assert.match(sessionTitle(sessions[0]!), /Thu 12\/31 · 10 AM — 2 candidates · 1 confirmed/);
  assert.equal(reminderTextsSent(first), false);
  assert.equal(resultLabel("no_show"), "NCNS");
  const csv = interviewsCsv([first], () => "Alex");
  assert.match(csv, /Name,Number,Interview Date,Interview Time,Confirmed\?/);
  assert.match(csv, /Riley/);
});

test("spreadsheet rows missing a first name or valid phone go to needs fixing", () => {
  const preview = previewAssistantPipelineImport(
    [
      { first_name: "", phone: "4805550188" },
      { first_name: "Morgan", phone: "" },
      { first_name: "Quinn", phone: "4805550189" },
    ],
    new Set(),
    new Set(["+14805550189"]),
  );
  assert.equal(preview.adds.length, 1);
  assert.equal(preview.needsFixing.length, 2);
});
