import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_RECRUITERS } from "./defaults";
import { createCandidate, createInitialIecState, parseCandidateInput } from "./iec";
import {
  classHeaderCounts,
  classHeaderTitle,
  classPersonStatus,
  groupInterviewSessions,
  groupUpcomingClasses,
  interviewsCsv,
  reminderTextsSent,
  resultLabel,
  sessionTitle,
} from "./iecInterviews";
import { matchesSearch, paginateCandidates, parseListFilters } from "./iec";
import { officeFromPath } from "./officeMemory";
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

test("upcoming classes keep today and future dates, grouped soonest first, and history stays paginated", () => {
  const todayClass = {
    ...candidate({ firstName: "Today", phone: "4805550101", iecInterviewDate: "2026-12-31", iecInterviewTime: "10:00" }),
    confirmationStatus: "confirmed" as const,
  };
  const laterClass = candidate({
    firstName: "Later",
    phone: "4805550102",
    iecInterviewDate: "2027-01-01",
    iecInterviewTime: "14:00",
  });
  const hiredLater = {
    ...candidate({ firstName: "Hired", phone: "4805550103", iecInterviewDate: "2027-01-01", iecInterviewTime: "14:00" }),
    outcome: "hired" as const,
    confirmationStatus: "confirmed" as const,
  };
  const past = candidate({
    firstName: "Past",
    phone: "4805550104",
    iecInterviewDate: "2026-12-29",
    iecInterviewTime: "10:00",
  });
  const upcoming = groupUpcomingClasses([laterClass, past, todayClass, hiredLater], "2026-12-31");
  assert.equal(upcoming.length, 2);
  assert.equal(upcoming[0]?.date, "2026-12-31");
  assert.equal(upcoming[1]?.date, "2027-01-01");
  assert.equal(classHeaderTitle(upcoming[0]!), "Thu 12/31 · 10 AM");
  assert.equal(classHeaderCounts(upcoming[1]!), "2 booked · 1 confirmed");
  assert.equal(classPersonStatus(todayClass), "Confirmed");
  assert.equal(classPersonStatus(laterClass), "Not confirmed");
  assert.equal(classPersonStatus(hiredLater), "Hired");

  const historyRows = Array.from({ length: 45 }, (_, index) =>
    candidate({
      firstName: `History${index}`,
      phone: `480555${String(2000 + index).padStart(4, "0")}`,
      iecInterviewDate: "2026-12-29",
      iecInterviewTime: "10:00",
    }),
  );
  const page = paginateCandidates([...historyRows, todayClass, laterClass], { window: "history", page: 2, pageSize: 40, office: "mesa" }, "2026-12-31");
  assert.equal(page.total, 45);
  assert.equal(page.candidates.length, 5);
  assert.equal(page.dates?.[0], "2026-12-29");
  const searched = paginateCandidates([...historyRows, todayClass], { window: "history", query: "History10", office: "mesa" }, "2026-12-31");
  assert.equal(searched.total, 1);
  assert.equal(searched.candidates[0]?.firstName, "History10");
  const dated = paginateCandidates([...historyRows, past], { window: "history", iecDate: "2026-12-29", office: "mesa" }, "2026-12-31");
  assert.equal(dated.total, 46);
  const upcomingPage = paginateCandidates([todayClass, laterClass, hiredLater, past], { window: "upcoming", office: "mesa" }, "2026-12-31");
  assert.equal(upcomingPage.total, 3);
  assert.equal(upcomingPage.candidates.some((row) => row.firstName === "Past"), false);
  assert.deepEqual(parseListFilters(new URLSearchParams("window=upcoming")).window, "upcoming");
  assert.deepEqual(parseListFilters(new URLSearchParams("window=history")).window, "history");
});

test("IEC history paths stay on Mesa and newest past classes sort first", () => {
  assert.equal(officeFromPath("/iec"), "mesa");
  assert.equal(officeFromPath("/iec/history"), "mesa");
  const older = candidate({ firstName: "Older", phone: "4805550181", iecInterviewDate: "2026-12-22", iecInterviewTime: "14:00" });
  const newer = candidate({ firstName: "Newer", phone: "4805550182", iecInterviewDate: "2026-12-29", iecInterviewTime: "10:00" });
  const sessions = groupInterviewSessions([older, newer], "2026-12-30", { newestFirst: true });
  assert.equal(sessions[0]?.date, "2026-12-29");
  assert.equal(sessions[1]?.date, "2026-12-22");
});

test("name search does not treat leftover digits as a phone match", () => {
  const person = candidate({ firstName: "Andrea", lastName: "Speed", phone: "4805550144" });
  assert.equal(matchesSearch(person, "Andrea"), true);
  assert.equal(matchesSearch(person, "480555"), true);
  assert.equal(matchesSearch(person, "(480) 555-0144"), true);
  assert.equal(matchesSearch(person, "Zzzz1"), false);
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
