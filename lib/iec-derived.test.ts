import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

process.env.TEAM_PASSCODE = "tempe-mesa";
process.env.BOARD_FILE = path.join(mkdtempSync(path.join(tmpdir(), "derived-board-")), "board.json");
process.env.IEC_FILE = path.join(mkdtempSync(path.join(tmpdir(), "derived-iec-")), "iec.json");
process.env.IEC_PIPELINE_FILE = path.join(mkdtempSync(path.join(tmpdir(), "derived-pipeline-")), "pipeline.json");

import { GET as GET_CANDIDATES, POST as POST_CANDIDATE } from "../app/api/iec/candidates/route";
import { POST as POST_PRIOR_FLAGS } from "../app/api/iec/prior-flags/route";
import { GET as GET_PRIOR } from "../app/api/iec/prior/route";
import { GET as GET_VERSION } from "../app/api/version/route";
import { DEFAULT_RECRUITERS } from "./defaults";
import { createCandidate, createInitialIecState, parseCandidateInput } from "./iec";
import { buildIecSummary, buildPriorIndex, candidateInSummary } from "./iecDerived";
import { priorFlagsForPhones, priorForPersonFromEntries } from "./iecPrior";
import { getIecRepository, resetIecRepositoryForTests } from "./iecStore";
import { resetRepositoryForTests } from "./store";

const passcode = { "content-type": "application/json", "x-team-passcode": "tempe-mesa" };

function candidate(overrides: Record<string, unknown> = {}, now = new Date("2026-12-30T18:00:00.000Z")) {
  const clock = { now, id: () => `id-${String(overrides.phone ?? "x")}-${String(overrides.iecInterviewDate ?? "none")}` };
  const input = parseCandidateInput(
    {
      firstName: "Riley",
      lastName: "Sample",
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

test("summary keeps upcoming and last 14 days, and drops older history", () => {
  const today = "2026-12-30";
  const upcoming = candidate({ phone: "4805550101", iecInterviewDate: "2026-12-31" });
  const recent = candidate({ phone: "4805550102", firstName: "Recent", iecInterviewDate: "2026-12-18" });
  const old = candidate(
    { phone: "4805550103", firstName: "Older", iecInterviewDate: "2026-11-03" },
    new Date("2026-11-03T18:00:00.000Z"),
  );
  old.createdAt = "2026-11-03T18:00:00.000Z";
  old.updatedAt = "2026-11-03T18:00:00.000Z";
  old.expressInterviewDate = "2026-11-03";

  assert.equal(candidateInSummary(upcoming, today), true);
  assert.equal(candidateInSummary(recent, today), true);
  assert.equal(candidateInSummary(old, today), false);

  const summary = buildIecSummary(
    { schemaVersion: 1, updatedAt: "2026-12-30T18:00:00.000Z", candidates: [upcoming, recent, old] },
    today,
  );
  assert.equal(summary.total, 3);
  assert.equal(summary.candidates.some((row) => row.phone === old.phone), false);
  assert.equal(summary.candidates.some((row) => row.phone === upcoming.phone), true);
  assert.equal(summary.candidates.some((row) => row.phone === recent.phone), true);
  assert.ok(summary.last14Days < summary.total);
});

test("prior index answers phone and name lookups without the full candidate record", () => {
  const first = candidate({ phone: "4805550144", iecInterviewDate: "2026-10-01" });
  first.outcome = "no_show";
  const second = candidate({ phone: "4805550144", firstName: "Riley", lastName: "Sample", iecInterviewDate: "2026-12-31" });
  const index = buildPriorIndex({
    schemaVersion: 1,
    updatedAt: "2026-12-30T18:00:00.000Z",
    candidates: [first, second],
  });
  const prior = priorForPersonFromEntries(index.entries, { phone: "4805550144", excludeId: second.id });
  assert.equal(prior?.count, 1);
  assert.equal(prior?.lastResult, "NCNS");

  const flags = priorFlagsForPhones(index.entries, ["+14805550144", "+14805550999"]);
  assert.equal(flags["+14805550144"]?.count, 1);
  assert.equal(flags["+14805550999"], null);
});

test("writes refresh derived IEC records and bump the version key", async () => {
  resetRepositoryForTests();
  resetIecRepositoryForTests();
  const created = await POST_CANDIDATE(
    new Request("http://local/api/iec/candidates", {
      method: "POST",
      headers: passcode,
      body: JSON.stringify({
        firstName: "Avery",
        lastName: "Upcoming",
        phone: "4805550188",
        office: "mesa",
        positionType: "admissions",
        recruiterId: "rec_alex",
        iecInterviewDate: "2027-01-01",
        iecInterviewTime: "10:00",
      }),
    }),
  );
  assert.equal(created.status, 201);

  const repo = getIecRepository();
  const summary = await repo.readSummary();
  const index = await repo.readPriorIndex();
  assert.equal(summary.candidates.some((row) => row.firstName === "Avery"), true);
  assert.equal(index.entries.some((row) => row.firstName === "Avery"), true);

  const summaryFile = JSON.parse(readFileSync(`${process.env.IEC_FILE}.summary.json`, "utf8")) as { total: number };
  const indexFile = JSON.parse(readFileSync(`${process.env.IEC_FILE}.prior-index.json`, "utf8")) as { entries: unknown[] };
  assert.equal(summaryFile.total >= 1, true);
  assert.equal(indexFile.entries.length >= 1, true);

  const versionBefore = await repo.readVersion();
  const upcoming = await GET_CANDIDATES(new Request(`http://local/api/iec/candidates?window=upcoming&office=mesa`));
  const upcomingBody = (await upcoming.json()) as { candidates: { firstName: string }[] };
  assert.equal(upcoming.status, 200);
  assert.equal(upcomingBody.candidates.some((row) => row.firstName === "Avery"), true);

  const prior = await GET_PRIOR(new Request("http://local/api/iec/prior?phone=4805550188&firstName=Avery&lastName=Upcoming"));
  const priorBody = (await prior.json()) as { prior: { count: number } | null };
  assert.equal(prior.status, 200);
  assert.equal(priorBody.prior?.count, 1);

  const flags = await POST_PRIOR_FLAGS(
    new Request("http://local/api/iec/prior-flags", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phones: ["+14805550188"] }),
    }),
  );
  assert.equal(flags.status, 200);

  const version = await GET_VERSION();
  const versionBody = (await version.json()) as { iec?: string };
  assert.equal(version.status, 200);
  assert.equal(versionBody.iec, versionBefore);
  assert.notEqual(versionBody.iec, "0");
});

test("version check changes after an IEC write", async () => {
  resetRepositoryForTests();
  resetIecRepositoryForTests();
  const before = (await (await GET_VERSION()).json()) as { iec?: string };
  const created = await POST_CANDIDATE(
    new Request("http://local/api/iec/candidates", {
      method: "POST",
      headers: passcode,
      body: JSON.stringify({
        firstName: "Blake",
        lastName: "Version",
        phone: "4805550191",
        office: "mesa",
        positionType: "admissions",
        recruiterId: "rec_alex",
        iecInterviewDate: "2027-01-05",
        iecInterviewTime: "11:00",
      }),
    }),
  );
  assert.equal(created.status, 201);
  const after = (await (await GET_VERSION()).json()) as { iec?: string };
  assert.notEqual(after.iec, before.iec);
});
