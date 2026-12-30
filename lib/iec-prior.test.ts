import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_RECRUITERS } from "./defaults";
import { createCandidate, createInitialIecState, parseCandidateInput } from "./iec";
import { findPriorSubmissions } from "./iecPrior";

function saved(overrides: Record<string, unknown> = {}) {
  let n = 0;
  const clock = { now: new Date("2026-10-02T18:00:00.000Z"), id: () => `id-${++n}` };
  const input = parseCandidateInput(
    {
      firstName: "Riley",
      lastName: "Sample",
      phone: "4805550144",
      office: "mesa",
      positionType: "admissions",
      recruiterId: "rec_alex",
      iecInterviewDate: "2026-10-01",
      iecInterviewTime: "10:00",
      ...overrides,
    },
    DEFAULT_RECRUITERS,
  );
  const created = createCandidate(createInitialIecState(clock.now), input, clock).candidate;
  return { ...created, outcome: "no_show" as const };
}

test("prior submissions match phone first, then exact first and last name", () => {
  const history = [saved()];
  const byPhone = findPriorSubmissions(history, { phone: "(480) 555-0144", firstName: "Other", lastName: "Person" });
  assert.ok(byPhone);
  assert.equal(byPhone?.count, 1);
  assert.equal(byPhone?.lastResult, "NCNS");
  assert.equal(byPhone?.severe, true);
  assert.match(byPhone?.message ?? "", /Submitted to IEC before: 2026-10-01 — NCNS/);

  const byName = findPriorSubmissions(history, { phone: "4805550199", firstName: "Riley", lastName: "Sample" });
  assert.equal(byName?.count, 1);

  const miss = findPriorSubmissions(history, { phone: "4805550199", firstName: "Riley", lastName: "Other" });
  assert.equal(miss, null);
});

test("a candidate does not count as their own prior submission", () => {
  const row = saved();
  assert.equal(findPriorSubmissions([row], { phone: row.phone, firstName: row.firstName, lastName: row.lastName, excludeId: row.id }), null);
});
