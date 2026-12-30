import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

process.env.TEAM_PASSCODE = "tempe-mesa";
process.env.IMPORT_TOKEN = "import-secret-token";
process.env.ZIP_IMPORT_TOKEN = "zip-secret-token";
process.env.BOARD_FILE = path.join(mkdtempSync(path.join(tmpdir(), "zip-board-")), "board.json");
process.env.IEC_FILE = path.join(mkdtempSync(path.join(tmpdir(), "zip-iec-")), "iec.json");
process.env.IEC_PIPELINE_FILE = path.join(mkdtempSync(path.join(tmpdir(), "zip-iec-pipeline-")), "pipeline.json");
process.env.TEMPE_PIPELINE_FILE = path.join(mkdtempSync(path.join(tmpdir(), "zip-tempe-pipeline-")), "pipeline.json");
process.env.IEC_STOP_FILE = path.join(mkdtempSync(path.join(tmpdir(), "zip-stop-")), "stop.json");
process.env.ZIP_FILE_TEMPE = path.join(mkdtempSync(path.join(tmpdir(), "zip-tempe-")), "zip.json");
process.env.ZIP_FILE_MESA = path.join(mkdtempSync(path.join(tmpdir(), "zip-mesa-")), "zip.json");

import { POST as ZIP_IMPORT } from "../app/api/zip/import/route";
import { GET as ZIP_LIST } from "../app/api/zip/applicants/route";
import { POST as ZIP_ACTION } from "../app/api/zip/applicants/[id]/route";
import { officeZipRecruiterUrl } from "./offices";
import { resetIecRepositoryForTests, getIecRepository } from "./iecStore";
import { getOfficePipelineRepository, getPipelineRepository, resetPipelineStoresForTests } from "./iecPipelineStore";
import { resetRepositoryForTests } from "./store";
import { setWhippyClientForTests } from "./whippy";
import { createInitialZipState, filterZipApplicants, parseCandidateUrl } from "./zipApplicants";
import { importZipApplicants } from "./zipImport";
import { getZipRepository, resetZipStoresForTests } from "./zipStore";

const passcode = { "x-team-passcode": "tempe-mesa", "content-type": "application/json" };
const zipAuth = { authorization: "Bearer zip-secret-token", "content-type": "application/json" };

function resetAll() {
  resetRepositoryForTests();
  resetIecRepositoryForTests();
  resetPipelineStoresForTests();
  resetZipStoresForTests();
  rmSync(process.env.IEC_FILE as string, { force: true });
  rmSync(process.env.IEC_PIPELINE_FILE as string, { force: true });
  rmSync(process.env.TEMPE_PIPELINE_FILE as string, { force: true });
  rmSync(process.env.ZIP_FILE_TEMPE as string, { force: true });
  rmSync(process.env.ZIP_FILE_MESA as string, { force: true });
}

function sampleApplicant(overrides: Record<string, unknown> = {}) {
  return {
    name: "Riley Example",
    phone: "4805550144",
    email: "riley.example@example.com",
    jobId: "job-example-1",
    jobTitle: "EXAMPLE Warehouse Associate",
    location: "Tempe, AZ",
    appliedAt: "2026-12-28T15:00:00.000Z",
    candidateUrl: "https://www.ziprecruiter.com/example/riley",
    ...overrides,
  };
}

test("each office has a configurable ZipRecruiter employer URL", () => {
  assert.equal(officeZipRecruiterUrl("tempe"), "https://www.ziprecruiter.com/emp/candidates");
  assert.equal(officeZipRecruiterUrl("mesa"), "https://www.ziprecruiter.com/emp/candidates");
});

test("candidateUrl is optional and must be https when present", () => {
  assert.equal(parseCandidateUrl(""), "");
  assert.equal(parseCandidateUrl("https://www.ziprecruiter.com/example/riley"), "https://www.ziprecruiter.com/example/riley");
  assert.throws(() => parseCandidateUrl("http://example.com/riley"), /https/);
});

test("import requires the Zip token, name, and phone, and never sends texts", async () => {
  resetAll();
  let sends = 0;
  setWhippyClientForTests({
    async listChannels() {
      return [{ id: "ch", name: "Mesa", phone: "+14805550000" }];
    },
    async sendSms() {
      sends += 1;
      return { id: "msg-zip" };
    },
  });

  const denied = await ZIP_IMPORT(
    new Request("http://local/api/zip/import", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer wrong-token" },
      body: JSON.stringify({ office: "tempe", applicants: [sampleApplicant()] }),
    }),
  );
  assert.equal(denied.status, 401);

  const dry = await ZIP_IMPORT(
    new Request("http://local/api/zip/import", {
      method: "POST",
      headers: zipAuth,
      body: JSON.stringify({
        office: "tempe",
        dryRun: true,
        applicants: [sampleApplicant(), { name: "", phone: "4805550101", jobId: "job-bad" }],
      }),
    }),
  );
  const dryBody = (await dry.json()) as { new: number; invalid: number; dryRun: boolean };
  assert.equal(dry.status, 200);
  assert.equal(dryBody.dryRun, true);
  assert.equal(dryBody.new, 1);
  assert.equal(dryBody.invalid, 1);
  assert.equal((await getZipRepository("tempe").read()).applicants.length, 0);

  const imported = await ZIP_IMPORT(
    new Request("http://local/api/zip/import", {
      method: "POST",
      headers: zipAuth,
      body: JSON.stringify({
        office: "tempe",
        applicants: [
          sampleApplicant(),
          sampleApplicant({ name: "Riley Example", email: "riley.updated@example.com" }),
          { phone: "4805550199", jobId: "job-missing-name" },
        ],
      }),
    }),
  );
  const importedBody = (await imported.json()) as { new: number; skipped: number; invalid: number };
  assert.equal(imported.status, 200);
  assert.equal(importedBody.new, 1);
  assert.equal(importedBody.skipped, 1);
  assert.equal(importedBody.invalid, 1);
  const tempe = await getZipRepository("tempe").read();
  assert.equal(tempe.applicants.length, 1);
  assert.equal(tempe.applicants[0]?.candidateUrl, "https://www.ziprecruiter.com/example/riley");
  assert.equal(sends, 0);
  setWhippyClientForTests(null);
});

test("IMPORT_TOKEN works when ZIP_IMPORT_TOKEN is unset", async () => {
  resetAll();
  const previous = process.env.ZIP_IMPORT_TOKEN;
  delete process.env.ZIP_IMPORT_TOKEN;
  const imported = await ZIP_IMPORT(
    new Request("http://local/api/zip/import", {
      method: "POST",
      headers: { authorization: "Bearer import-secret-token", "content-type": "application/json" },
      body: JSON.stringify({ office: "mesa", applicants: [sampleApplicant({ location: "Mesa, AZ" })] }),
    }),
  );
  process.env.ZIP_IMPORT_TOKEN = previous;
  assert.equal(imported.status, 200);
  assert.equal((await getZipRepository("mesa").read()).applicants.length, 1);
});

test("dedupe is phone plus job id, and offices never share applicants", async () => {
  resetAll();
  const clock = { now: new Date("2026-12-30T18:00:00.000Z"), id: () => "id-1" };
  const first = importZipApplicants(
    createInitialZipState("tempe", clock.now),
    [sampleApplicant(), sampleApplicant({ jobId: "job-example-2", jobTitle: "EXAMPLE Forklift" })],
    clock,
    false,
  );
  assert.equal(first.result.new, 2);
  const second = importZipApplicants(
    first.state,
    [sampleApplicant({ jobTitle: "EXAMPLE Warehouse Associate Updated" })],
    { now: new Date("2026-12-30T19:00:00.000Z"), id: () => "id-2" },
    false,
  );
  assert.equal(second.result.updated, 1);
  assert.equal(second.state.applicants.length, 2);
  assert.equal(second.state.applicants.find((row) => row.jobId === "job-example-1")?.jobTitle, "EXAMPLE Warehouse Associate Updated");

  await ZIP_IMPORT(
    new Request("http://local/api/zip/import", {
      method: "POST",
      headers: zipAuth,
      body: JSON.stringify({ office: "tempe", applicants: [sampleApplicant()] }),
    }),
  );
  await ZIP_IMPORT(
    new Request("http://local/api/zip/import", {
      method: "POST",
      headers: zipAuth,
      body: JSON.stringify({
        office: "mesa",
        applicants: [sampleApplicant({ name: "Morgan Example", phone: "4805550177", location: "Mesa, AZ" })],
      }),
    }),
  );

  const tempeList = await ZIP_LIST(new Request("http://local/api/zip/applicants?office=tempe", { headers: passcode }));
  const mesaList = await ZIP_LIST(new Request("http://local/api/zip/applicants?office=mesa", { headers: passcode }));
  const tempeBody = (await tempeList.json()) as { applicants: Array<{ name: string; office: string }> };
  const mesaBody = (await mesaList.json()) as { applicants: Array<{ name: string; office: string }> };
  assert.equal(tempeList.status, 200);
  assert.equal(mesaList.status, 200);
  assert.equal(tempeBody.applicants.length, 1);
  assert.equal(mesaBody.applicants.length, 1);
  assert.equal(tempeBody.applicants[0]?.name, "Riley Example");
  assert.equal(mesaBody.applicants[0]?.name, "Morgan Example");
  assert.equal(tempeBody.applicants.every((row) => row.office === "tempe"), true);
  assert.equal(mesaBody.applicants.every((row) => row.office === "mesa"), true);

  const newest = filterZipApplicants(
    [
      { ...second.state.applicants[0]!, appliedAt: "2026-12-20T00:00:00.000Z" },
      { ...second.state.applicants[1]!, appliedAt: "2026-12-29T00:00:00.000Z" },
    ],
    {},
  );
  assert.equal(newest[0]?.appliedAt, "2026-12-29T00:00:00.000Z");
});

test("move to pipeline copies into that office only and never texts", async () => {
  resetAll();
  let sends = 0;
  setWhippyClientForTests({
    async listChannels() {
      return [{ id: "ch", name: "Mesa", phone: "+14805550000" }];
    },
    async sendSms() {
      sends += 1;
      return { id: "msg-zip-move" };
    },
  });

  await ZIP_IMPORT(
    new Request("http://local/api/zip/import", {
      method: "POST",
      headers: zipAuth,
      body: JSON.stringify({
        office: "mesa",
        applicants: [sampleApplicant({ name: "Avery Example", phone: "4805550188", location: "Mesa, AZ" })],
      }),
    }),
  );
  const mesaApplicant = (await getZipRepository("mesa").read()).applicants[0]!;
  const moved = await ZIP_ACTION(
    new Request(`http://local/api/zip/applicants/${mesaApplicant.id}`, {
      method: "POST",
      headers: passcode,
      body: JSON.stringify({ office: "mesa", action: "move_to_pipeline" }),
    }),
    { params: Promise.resolve({ id: mesaApplicant.id }) },
  );
  assert.equal(moved.status, 200);
  const mesaPipeline = await getPipelineRepository().read();
  assert.equal(mesaPipeline.people.length, 1);
  assert.equal(mesaPipeline.people[0]?.source, "ziprecruiter");
  assert.equal(mesaPipeline.people[0]?.doNotAutoText, true);
  assert.equal(mesaPipeline.people[0]?.office, "mesa");
  assert.equal((await getOfficePipelineRepository("tempe").read()).people.length, 0);
  assert.equal((await getZipRepository("mesa").read()).applicants[0]?.status, "moved_to_pipeline");

  await ZIP_IMPORT(
    new Request("http://local/api/zip/import", {
      method: "POST",
      headers: zipAuth,
      body: JSON.stringify({ office: "tempe", applicants: [sampleApplicant()] }),
    }),
  );
  const tempeApplicant = (await getZipRepository("tempe").read()).applicants[0]!;
  const tempeMoved = await ZIP_ACTION(
    new Request(`http://local/api/zip/applicants/${tempeApplicant.id}`, {
      method: "POST",
      headers: passcode,
      body: JSON.stringify({ office: "tempe", action: "move_to_pipeline" }),
    }),
    { params: Promise.resolve({ id: tempeApplicant.id }) },
  );
  assert.equal(tempeMoved.status, 200);
  assert.equal((await getOfficePipelineRepository("tempe").read()).people[0]?.office, "tempe");
  assert.equal((await getPipelineRepository().read()).people.length, 1);
  assert.equal(sends, 0);
  assert.equal((await getIecRepository().read()).candidates.length, 0);
  setWhippyClientForTests(null);
});

test("submitted-before flag shows when the phone is already in the office pipeline", async () => {
  resetAll();
  await getPipelineRepository().upsert({
    firstName: "Avery",
    lastName: "Example",
    phone: "4805550188",
    office: "mesa",
    source: "staff",
  });
  await ZIP_IMPORT(
    new Request("http://local/api/zip/import", {
      method: "POST",
      headers: zipAuth,
      body: JSON.stringify({
        office: "mesa",
        applicants: [sampleApplicant({ name: "Avery Example", phone: "4805550188", location: "Mesa, AZ" })],
      }),
    }),
  );
  const list = await ZIP_LIST(new Request("http://local/api/zip/applicants?office=mesa", { headers: passcode }));
  const body = (await list.json()) as { applicants: Array<{ submittedBefore: { message: string } | null }> };
  assert.match(body.applicants[0]?.submittedBefore?.message ?? "", /Submitted before/);
});
