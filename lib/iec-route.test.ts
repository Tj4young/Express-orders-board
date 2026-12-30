import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

process.env.TEAM_PASSCODE = "tempe-mesa";
process.env.BOARD_FILE = path.join(mkdtempSync(path.join(tmpdir(), "iec-board-")), "board.json");
process.env.IEC_FILE = path.join(mkdtempSync(path.join(tmpdir(), "iec-pipeline-")), "iec.json");

import { GET, POST } from "../app/api/iec/candidates/route";
import { PATCH as PATCH_CANDIDATE } from "../app/api/iec/candidates/[id]/route";
import { PATCH as PATCH_MESSAGE } from "../app/api/iec/candidates/[id]/messages/route";
import { resetIecRepositoryForTests } from "./iecStore";
import { resetRepositoryForTests } from "./store";

const passcode = { "content-type": "application/json", "x-team-passcode": "tempe-mesa" };

function candidateBody(overrides: Record<string, unknown> = {}) {
  return {
    firstName: "Riley",
    lastName: "Sample",
    phone: "4805550144",
    email: "riley.sample@example.com",
    office: "mesa",
    positionType: "gen_csr",
    position: "Gen CSR",
    recruiterId: "rec_alex",
    iecContact: "Brandi",
    expressInterviewDate: "2026-12-28",
    expressInterviewTime: "11:00",
    iecInterviewDate: "2027-01-01",
    iecInterviewTime: "10:00",
    notes: "SAMPLE candidate",
    ...overrides,
  };
}

test("IEC API rejects a Wednesday interview and round-trips create, list, patch, and message status", async () => {
  resetRepositoryForTests();
  resetIecRepositoryForTests();

  const denied = await POST(
    new Request("http://local/api/iec/candidates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(candidateBody()),
    }),
  );
  assert.equal(denied.status, 401);

  const wednesday = await POST(
    new Request("http://local/api/iec/candidates", {
      method: "POST",
      headers: passcode,
      body: JSON.stringify(candidateBody({ iecInterviewDate: "2026-12-30" })),
    }),
  );
  assert.equal(wednesday.status, 400);
  const wednesdayBody = (await wednesday.json()) as { error?: string };
  assert.match(wednesdayBody.error ?? "", /Tuesday, Thursday, and Friday/);

  const created = await POST(
    new Request("http://local/api/iec/candidates", {
      method: "POST",
      headers: passcode,
      body: JSON.stringify(candidateBody()),
    }),
  );
  const createdBody = (await created.json()) as {
    error?: string;
    candidate?: { id: string; phone: string; office: string };
  };
  assert.equal(created.status, 201, createdBody.error);
  assert.equal(createdBody.candidate?.phone, "+14805550144");
  const id = createdBody.candidate?.id as string;

  const listed = await GET(new Request("http://local/api/iec/candidates?office=mesa&iecDate=2027-01-01&stage=iec_scheduled"));
  const listedBody = (await listed.json()) as { candidates: { id: string }[] };
  assert.equal(listed.status, 200);
  assert.equal(listedBody.candidates.length, 1);
  assert.equal(listedBody.candidates[0]?.id, id);

  const patched = await PATCH_CANDIDATE(
    new Request(`http://local/api/iec/candidates/${id}`, {
      method: "PATCH",
      headers: passcode,
      body: JSON.stringify({
        confirmationStatus: "confirmed",
        outcome: "hired",
        hireDetails: {
          startDate: "2027-01-06",
          startTime: "08:00",
          arriveBy: "7:45AM",
          hours: "M-F 8am-5pm",
          startContact: "Nicole",
          reportToLocation: "1352 W Southern Ave, Mesa, Arizona 85202",
          payRate: "$18/hr (bumps to $20/hr once hired on!)",
          notes: "",
        },
      }),
    }),
    { params: Promise.resolve({ id }) },
  );
  const patchedBody = (await patched.json()) as {
    error?: string;
    candidate?: { outcome: string; hireDetails: { startDate: string } | null };
  };
  assert.equal(patched.status, 200, patchedBody.error);
  assert.equal(patchedBody.candidate?.outcome, "hired");
  assert.equal(patchedBody.candidate?.hireDetails?.startDate, "2027-01-06");

  const startStage = await GET(new Request("http://local/api/iec/candidates?stage=start_confirmed"));
  const startBody = (await startStage.json()) as { candidates: { id: string }[] };
  assert.equal(startBody.candidates[0]?.id, id);

  const message = await PATCH_MESSAGE(
    new Request(`http://local/api/iec/candidates/${id}/messages`, {
      method: "PATCH",
      headers: passcode,
      body: JSON.stringify({ message: "startReminder", status: "sent" }),
    }),
    { params: Promise.resolve({ id }) },
  );
  const messageBody = (await message.json()) as {
    error?: string;
    candidate?: { messages: { startReminder: { status: string; at: string | null } } };
  };
  assert.equal(message.status, 200, messageBody.error);
  assert.equal(messageBody.candidate?.messages.startReminder.status, "sent");
  assert.ok(messageBody.candidate?.messages.startReminder.at);

  resetIecRepositoryForTests();
  const again = await GET(new Request("http://local/api/iec/candidates"));
  const againBody = (await again.json()) as {
    candidates: { id: string; messages: { startReminder: { status: string } } }[];
  };
  assert.equal(againBody.candidates[0]?.id, id);
  assert.equal(againBody.candidates[0]?.messages.startReminder.status, "sent");
});
