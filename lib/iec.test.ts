import assert from "node:assert/strict";
import test from "node:test";

import { BoardError } from "./board";
import { DEFAULT_RECRUITERS } from "./defaults";
import {
  candidateStage,
  createCandidate,
  createInitialIecState,
  isIecInterviewDay,
  normalizeUsPhone,
  parseCandidateInput,
  parseCandidatePatch,
  parseMessagePatch,
  updateCandidate,
  updateMessageStatus,
} from "./iec";
import { previewIecMessages } from "./iecTemplates";

const recruiters = DEFAULT_RECRUITERS;

function input(overrides: Record<string, unknown> = {}) {
  return {
    firstName: "Avery",
    lastName: "Sample",
    phone: "(480) 555-0101",
    email: "",
    office: "tempe",
    positionType: "admissions",
    position: "Admissions",
    recruiterId: "rec_ivonne",
    iecContact: "Nicole",
    dressCode: "BUSINESS CASUAL",
    expressInterviewDate: "2026-12-28",
    expressInterviewTime: "10:00",
    iecInterviewDate: "2026-12-31",
    iecInterviewTime: "09:30",
    notes: "SAMPLE",
    ...overrides,
  };
}

test("US mobile numbers normalize to E.164", () => {
  assert.equal(normalizeUsPhone("(480) 555-0101"), "+14805550101");
  assert.equal(normalizeUsPhone("480-555-0101"), "+14805550101");
  assert.equal(normalizeUsPhone("4805550101"), "+14805550101");
  assert.equal(normalizeUsPhone("1-480-555-0101"), "+14805550101");
  assert.equal(normalizeUsPhone("+1 480 555 0101"), "+14805550101");
  assert.throws(() => normalizeUsPhone("555-0101"), BoardError);
  assert.throws(() => normalizeUsPhone("0805550101"), BoardError);
});

test("IEC interview dates must be Tuesday, Thursday, or Friday", () => {
  assert.equal(isIecInterviewDay("2026-12-29"), true); // Tuesday
  assert.equal(isIecInterviewDay("2026-12-31"), true); // Thursday
  assert.equal(isIecInterviewDay("2027-01-01"), true); // Friday
  assert.equal(isIecInterviewDay("2026-12-30"), false); // Wednesday
  assert.equal(isIecInterviewDay("2027-01-02"), false); // Saturday
  assert.throws(
    () => parseCandidateInput(input({ iecInterviewDate: "2026-12-30", iecInterviewTime: "09:00" }), recruiters),
    /Tuesday, Thursday, and Friday/,
  );
  const parsed = parseCandidateInput(input({ phone: "480.555.0199" }), recruiters);
  assert.equal(parsed.phone, "+14805550199");
  assert.equal(parsed.iecInterviewDate, "2026-12-31");
});

test("creating and patching a candidate updates stage, hire details, messages, and activity", () => {
  let n = 0;
  const clock = { now: new Date("2026-12-30T18:00:00.000Z"), id: () => `id-${++n}` };
  const created = createCandidate(createInitialIecState(clock.now), parseCandidateInput(input(), recruiters), clock);
  assert.equal(created.candidate.phone, "+14805550101");
  assert.equal(candidateStage(created.candidate), "iec_scheduled");

  const confirmed = updateCandidate(
    created.state,
    created.candidate.id,
    parseCandidatePatch({ confirmationStatus: "confirmed" }, recruiters, created.candidate),
    clock,
  );
  assert.equal(candidateStage(confirmed.candidate), "confirmed");

  const hired = updateCandidate(
    confirmed.state,
    created.candidate.id,
    parseCandidatePatch(
      {
        outcome: "hired",
        hireDetails: {
          startDate: "2027-01-05",
          startTime: "08:00",
          arriveBy: "7:45AM",
          hours: "M-F 8am-5pm",
          startContact: "Brittney",
          reportToLocation: "1352 W Southern Ave, Mesa, Arizona 85202",
          reportToContact: "Brittney",
          payRate: "$18/hr (bumps to $20/hr once hired on!)",
          shift: "M-F 8am-5pm",
          notes: "SAMPLE hire",
        },
      },
      recruiters,
      confirmed.candidate,
    ),
    clock,
  );
  assert.equal(candidateStage(hired.candidate), "start_confirmed");
  assert.equal(hired.candidate.hireDetails?.payRate, "$18/hr (bumps to $20/hr once hired on!)");
  assert.equal(hired.candidate.hireDetails?.arriveBy, "7:45AM");

  const messaged = updateMessageStatus(
    hired.state,
    created.candidate.id,
    parseMessagePatch({ message: "reminder", status: "sent" }),
    clock,
  );
  assert.equal(messaged.candidate.messages.reminder.status, "sent");
  assert.ok(messaged.candidate.messages.reminder.at);
  assert.ok(messaged.candidate.activity.length >= 3);

  const preview = previewIecMessages(messaged.candidate, "Ivonne");
  assert.match(preview.expressConfirmation, /Your interview is booked/);
  assert.match(preview.expressConfirmation, /Ask for Ivonne/);
  assert.match(preview.iecConfirmation, /GROUP INTERVIEW CONFIRMATION/);
  assert.match(preview.iecConfirmation, /Please ask for Nicole/);
  assert.doesNotMatch(preview.iecConfirmation, /collections position/);
  assert.match(preview.hireConfirmation, /PLEASE BE THERE BY 7:45AM/);
  assert.match(preview.startReminder, /Please reply YES to confirm/);
  assert.match(preview.startDayReminder, /start Today/);
});

test("Collections interview preview adds the collections line and default pay", () => {
  const parsed = parseCandidateInput(
    input({
      office: "mesa",
      recruiterId: "rec_alex",
      positionType: "collections",
      position: "Collections",
    }),
    recruiters,
  );
  assert.equal(parsed.payRate, "$25/hr");
  let n = 0;
  const clock = { now: new Date("2026-12-30T18:00:00.000Z"), id: () => `id-${++n}` };
  const created = createCandidate(createInitialIecState(clock.now), parsed, clock);
  const preview = previewIecMessages(created.candidate, "Alex");
  assert.match(preview.iecConfirmation, /collections position working with an online university call center/);
  assert.match(preview.expressConfirmation, /849 N\. Dobson Rd\. #107, Mesa AZ 85201/);
  assert.match(preview.expressConfirmation, /Alex @ Express Employment Mesa/);
});
