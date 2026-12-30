import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

process.env.TEAM_PASSCODE = "tempe-mesa";
process.env.IMPORT_TOKEN = "import-secret-token";
process.env.BOARD_FILE = path.join(mkdtempSync(path.join(tmpdir(), "iec-board-")), "board.json");
process.env.IEC_FILE = path.join(mkdtempSync(path.join(tmpdir(), "iec-pipeline-")), "iec.json");
process.env.IEC_PIPELINE_FILE = path.join(mkdtempSync(path.join(tmpdir(), "iec-outreach-")), "pipeline.json");
process.env.IEC_STOP_FILE = path.join(mkdtempSync(path.join(tmpdir(), "iec-stop-")), "stop.json");
process.env.IEC_INFO_FILE = path.join(mkdtempSync(path.join(tmpdir(), "iec-info-")), "info.json");

import { POST as IMPORT } from "../app/api/iec/import/route";
import { POST as TEXT } from "../app/api/iec/pipeline/text/route";
import { POST as WEBHOOK } from "../app/api/iec/whippy-webhook/route";
import { GET as CRON } from "../app/api/iec/cron/route";
import { csvRowsToObjects, mapCsvRecord } from "./csv";
import { parseSpreadsheetBuffer } from "./iecImport";
import {
  assertPipelineMessage,
  classifyPipelineReply,
  renderPipelineText,
  textedWithinDay,
} from "./iecBulkGuards";
import { inQuietHours } from "./iecTexting";
import { resetIecRepositoryForTests, getIecRepository } from "./iecStore";
import { resetPipelineStoresForTests, getPipelineRepository } from "./iecPipelineStore";
import { resetRepositoryForTests } from "./store";
import { setWhippyClientForTests } from "./whippy";
import { runIecCron, handleInboundReply, sendDueEventMessages } from "./iecSend";
import { createCandidate, createInitialIecState, parseCandidateInput } from "./iec";
import { DEFAULT_RECRUITERS } from "./defaults";

const passcode = { "x-team-passcode": "tempe-mesa" };

function resetAll() {
  resetRepositoryForTests();
  resetIecRepositoryForTests();
  resetPipelineStoresForTests();
  rmSync(process.env.IEC_FILE as string, { force: true });
  rmSync(process.env.IEC_PIPELINE_FILE as string, { force: true });
  rmSync(process.env.IEC_STOP_FILE as string, { force: true });
}

test("CSV parsing is lenient with headers and names", () => {
  const csv = readFileSync(path.join(process.cwd(), "fixtures", "sample-pipeline.csv"), "utf8");
  const rows = csvRowsToObjects(csv).map(mapCsvRecord);
  assert.equal(rows[0]?.first_name, "Avery");
  assert.equal(rows[0]?.phone, "4805550101");
  assert.equal(rows[1]?.first_name, "Jordan");
  const mapped = mapCsvRecord({ "First Name": "Sam", Mobile: "4805550199", "Full Name": "Sam Sample" });
  assert.equal(mapped.first_name, "Sam");
  assert.equal(mapped.phone, "4805550199");
});

test("spreadsheet parser reads the sample CSV fixture", () => {
  const buffer = readFileSync(path.join(process.cwd(), "fixtures", "sample-candidates.csv"));
  const rows = parseSpreadsheetBuffer(buffer, "sample-candidates.csv");
  assert.equal(rows[0]?.stage, "IEC interview scheduled");
  assert.equal(rows[1]?.hire_or_start_date, "2026-10-05");
});

test("pipeline message guards catch length, emoji, and call-office wording", () => {
  assert.equal(renderPipelineText("Hi {first}, reply YES", ""), "Hi there, reply YES");
  assert.equal(renderPipelineText("Hi {first}, reply YES", "Avery"), "Hi Avery, reply YES");
  assert.doesNotThrow(() => assertPipelineMessage("Hi Avery, reply YES if you want an interview."));
  assert.throws(() => assertPipelineMessage("Hi Avery 🎉 reply YES"), /GSM-7|emoji/);
  assert.throws(() => assertPipelineMessage(`Hi Avery, ${"x".repeat(160)}`), /limit is 160/);
  assert.throws(() => assertPipelineMessage("Hi Avery, please call the office."), /call the office/);
  assert.throws(() => assertPipelineMessage("Hi Avery, please call office today."), /call the office/);
});

test("reply classification covers interested, not interested, and STOP", () => {
  assert.equal(classifyPipelineReply("YES"), "interested");
  assert.equal(classifyPipelineReply("What time Thursday?"), "interested");
  assert.equal(classifyPipelineReply("2 pm works"), "interested");
  assert.equal(classifyPipelineReply("not interested"), "not_interested");
  assert.equal(classifyPipelineReply("STOP"), "stop");
});

test("quiet hours and 24h dedupe helpers", () => {
  assert.equal(inQuietHours(new Date("2026-12-30T14:59:00.000Z")), true);
  assert.equal(inQuietHours(new Date("2026-12-30T15:00:00.000Z")), false);
  assert.equal(textedWithinDay("2026-12-30T16:00:00.000Z", new Date("2026-12-31T15:00:00.000Z")), true);
  assert.equal(textedWithinDay("2026-12-29T16:00:00.000Z", new Date("2026-12-31T16:00:00.000Z")), false);
});

test("import rejects rows missing a first name or valid phone in dryRun and real runs", async () => {
  resetAll();
  const csv = readFileSync(path.join(process.cwd(), "fixtures", "sample-pipeline-invalid.csv"), "utf8");
  const dry = await IMPORT(
    new Request("http://local/api/iec/import", {
      method: "POST",
      headers: { ...passcode, "content-type": "application/json" },
      body: JSON.stringify({ kind: "pipeline", dryRun: true, csv }),
    }),
  );
  const dryBody = (await dry.json()) as { added: number; errors: Array<{ row: number; error: string }>; needsFixing: unknown[] };
  assert.equal(dry.status, 200);
  assert.equal(dryBody.added, 0);
  assert.equal(dryBody.errors.length, 3);
  assert.equal(dryBody.needsFixing.length, 3);

  const real = await IMPORT(
    new Request("http://local/api/iec/import", {
      method: "POST",
      headers: { ...passcode, "content-type": "application/json" },
      body: JSON.stringify({ kind: "candidates", dryRun: false, csv }),
    }),
  );
  const realBody = (await real.json()) as { added: number; errors: unknown[] };
  assert.equal(real.status, 200);
  assert.equal(realBody.added, 0);
  assert.equal(realBody.errors.length, 3);
  assert.equal((await getIecRepository().read()).candidates.length, 0);
});

test("candidate import keeps one record per phone plus interview date and time", async () => {
  resetAll();
  const csv = readFileSync(path.join(process.cwd(), "fixtures", "sample-candidates-repeat.csv"), "utf8");
  const imported = await IMPORT(
    new Request("http://local/api/iec/import", {
      method: "POST",
      headers: { ...passcode, "content-type": "application/json" },
      body: JSON.stringify({ kind: "candidates", dryRun: false, csv }),
    }),
  );
  const body = (await imported.json()) as { added: number; error?: string };
  assert.equal(imported.status, 200, body.error);
  assert.equal(body.added, 3);
  const state = await getIecRepository().read();
  const riley = state.candidates.filter((candidate) => candidate.phone === "+14805550144");
  assert.equal(riley.length, 2);
  assert.equal(riley.every((candidate) => candidate.doNotAutoText && candidate.source === "import"), true);
  const first = riley.find((candidate) => candidate.iecInterviewDate === "2026-10-01");
  const second = riley.find((candidate) => candidate.iecInterviewDate === "2026-12-31");
  assert.equal(first?.confirmationStatus, "declined");
  assert.equal(first?.messages.reminder.status, "sent");
  assert.equal(first?.onboarding, "OB");
  assert.equal(first?.recruiterId, "rec_alex");
  assert.equal(first?.position, "Admissions");
  assert.equal(second?.messages.reminder.status, "skipped");
  assert.equal(second?.messages.reminder.status === "queued", false);
  assert.equal(second?.onboarding, "TEMPE");
  assert.equal(second?.position, "");
  assert.equal(second?.recruiterId, "rec_tim");
  assert.equal(second?.outcome, "no_show");

  const again = await IMPORT(
    new Request("http://local/api/iec/import", {
      method: "POST",
      headers: { ...passcode, "content-type": "application/json" },
      body: JSON.stringify({ kind: "candidates", dryRun: false, csv }),
    }),
  );
  assert.equal(again.status, 200);
  assert.equal((await getIecRepository().read()).candidates.length, 3);
});

test("import never sends texts and marks imported candidates doNotAutoText", async () => {
  resetAll();
  let sends = 0;
  setWhippyClientForTests({
    async listChannels() {
      return [{ id: "ch", name: "Mesa", phone: "+14805550000" }];
    },
    async sendSms() {
      sends += 1;
      return { id: "msg-1" };
    },
  });
  process.env.IEC_TEXTING_ENABLED = "true";
  process.env.WHIPPY_CHANNEL_ID = "ch";
  process.env.WHIPPY_API_KEY = "key";

  const csv = readFileSync(path.join(process.cwd(), "fixtures", "sample-candidates.csv"), "utf8");
  const dry = await IMPORT(
    new Request("http://local/api/iec/import", {
      method: "POST",
      headers: { ...passcode, "content-type": "application/json" },
      body: JSON.stringify({ kind: "candidates", dryRun: true, csv }),
    }),
  );
  const dryBody = (await dry.json()) as { added: number; dryRun: boolean };
  assert.equal(dry.status, 200);
  assert.equal(dryBody.dryRun, true);
  assert.equal(dryBody.added, 2);
  assert.equal((await getIecRepository().read()).candidates.length, 0);

  const imported = await IMPORT(
    new Request("http://local/api/iec/import", {
      method: "POST",
      headers: { authorization: "Bearer import-secret-token", "content-type": "text/csv" },
      body: csv,
    }),
  );
  const importedBody = (await imported.json()) as { added: number; error?: string };
  assert.equal(imported.status, 200, importedBody.error);
  const state = await getIecRepository().read();
  assert.equal(state.candidates.length, 2);
  assert.equal(state.candidates[0]?.source, "import");
  assert.equal(state.candidates[0]?.doNotAutoText, true);
  assert.equal(state.candidates[0]?.messages.iecConfirmation.status, "skipped");
  assert.equal(state.candidates[0]?.iecInterviewDate, "2026-12-30");
  assert.equal(sends, 0);

  const again = await IMPORT(
    new Request("http://local/api/iec/import", {
      method: "POST",
      headers: { ...passcode, "content-type": "application/json" },
      body: JSON.stringify({
        kind: "candidates",
        dryRun: false,
        rows: csvRowsToObjects(csv),
      }),
    }),
  );
  assert.equal(again.status, 200);
  assert.equal((await getIecRepository().read()).candidates.length, 2);
  assert.equal(sends, 0);
  setWhippyClientForTests(null);
  delete process.env.IEC_TEXTING_ENABLED;
});

test("cron and event sends skip doNotAutoText candidates", async () => {
  resetAll();
  let sends = 0;
  setWhippyClientForTests({
    async listChannels() {
      return [{ id: "ch", name: "Mesa", phone: "+14805550000" }];
    },
    async sendSms() {
      sends += 1;
      return { id: "msg-2" };
    },
  });
  process.env.IEC_TEXTING_ENABLED = "true";
  process.env.WHIPPY_CHANNEL_ID = "ch";
  process.env.WHIPPY_API_KEY = "key";
  process.env.CRON_SECRET = "cron-secret";

  const csv = readFileSync(path.join(process.cwd(), "fixtures", "sample-candidates.csv"), "utf8");
  await IMPORT(
    new Request("http://local/api/iec/import?kind=candidates", {
      method: "POST",
      headers: { ...passcode, "content-type": "text/csv" },
      body: csv,
    }),
  );
  const candidate = (await getIecRepository().read()).candidates[0]!;
  await sendDueEventMessages(null, candidate);
  await runIecCron(new Date("2026-12-31T00:05:00.000Z"));
  const cron = await CRON(new Request("http://local/api/iec/cron?secret=cron-secret"));
  assert.equal(cron.status, 200);
  assert.equal(sends, 0);
  setWhippyClientForTests(null);
  delete process.env.IEC_TEXTING_ENABLED;
});

test("webhook STOP marks do-not-text and pipeline replies classify", async () => {
  resetAll();
  process.env.WHIPPY_WEBHOOK_SECRET = "hook-secret";
  await getPipelineRepository().upsert({
    firstName: "Avery",
    lastName: "Sample",
    phone: "4805550101",
    office: "mesa",
    source: "staff",
  });
  const interested = await WEBHOOK(
    new Request("http://local/api/iec/whippy-webhook?secret=hook-secret", {
      method: "POST",
      body: JSON.stringify({
        event: "message.created",
        data: { direction: "INBOUND", from: "+14805550101", body: "YES Thursday works" },
      }),
    }),
  );
  assert.equal(interested.status, 200);
  let person = (await getPipelineRepository().read()).people[0];
  assert.equal(person?.replyClass, "interested");

  const stop = await WEBHOOK(
    new Request("http://local/api/iec/whippy-webhook?secret=hook-secret", {
      method: "POST",
      body: JSON.stringify({
        event: "message.created",
        data: { direction: "INBOUND", from: "+14805550101", body: "STOP" },
      }),
    }),
  );
  assert.equal(stop.status, 200);
  person = (await getPipelineRepository().read()).people[0];
  assert.equal(person?.status, "do_not_text");
});

test("bulk text honors confirm, 24h dedupe, quiet hours, and test mode destination", async () => {
  resetAll();
  const sentTo: string[] = [];
  setWhippyClientForTests({
    async listChannels() {
      return [{ id: "ch", name: "Mesa", phone: "+14805550000" }];
    },
    async sendSms(input) {
      sentTo.push(input.to);
      return { id: `msg-${sentTo.length}` };
    },
  });
  process.env.IEC_TEXTING_ENABLED = "true";
  process.env.IEC_TEST_PHONE = "+14805550999";
  process.env.WHIPPY_CHANNEL_ID = "ch";
  process.env.WHIPPY_API_KEY = "key";

  await getPipelineRepository().upsert({
    firstName: "Avery",
    phone: "4805550111",
    office: "mesa",
  });

  const denied = await TEXT(
    new Request("http://local/api/iec/pipeline/text", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Hi {first}, reply YES", confirm: true }),
    }),
  );
  assert.equal(denied.status, 401);

  const { sendPipelineBulk } = await import("./iecBulkSend");
  const quiet = await sendPipelineBulk({
    body: "Hi {first}, Express Mesa here. Reply YES if you want an interview.",
    tab: "all",
    now: new Date("2026-12-30T14:00:00.000Z"),
    throttleMs: 0,
  });
  assert.equal(quiet.queued, true);
  assert.equal(sentTo.length, 0);

  const sentAt = new Date();
  const live = await sendPipelineBulk({
    body: "Hi {first}, Express Mesa here. Reply YES if you want an interview.",
    tab: "all",
    now: sentAt,
    throttleMs: 0,
    ignoreQuietHours: true,
  });
  assert.equal(live.sent, 1, JSON.stringify(live));
  assert.deepEqual(sentTo, ["+14805550999"]);

  const again = await sendPipelineBulk({
    body: "Hi {first}, Express Mesa here. Reply YES if you want an interview.",
    tab: "all",
    now: new Date(sentAt.getTime() + 60 * 60 * 1000),
    throttleMs: 0,
    ignoreQuietHours: true,
  });
  assert.equal(again.skipped, 1);
  assert.equal(again.recipients[0]?.reason, "texted in the last 24 hours");
  assert.equal(sentTo.length, 1);

  setWhippyClientForTests(null);
  delete process.env.IEC_TEXTING_ENABLED;
  delete process.env.IEC_TEST_PHONE;
});

test("webhook does not auto-confirm imported candidates", async () => {
  resetAll();
  process.env.WHIPPY_WEBHOOK_SECRET = "hook-secret";
  let n = 0;
  const clock = { now: new Date("2026-12-30T18:00:00.000Z"), id: () => `id-${++n}` };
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
    },
    DEFAULT_RECRUITERS,
  );
  const created = createCandidate(createInitialIecState(clock.now), input, clock);
  await getIecRepository().writeState({
    ...created.state,
    candidates: [{ ...created.candidate, source: "import", doNotAutoText: true }],
  });
  await handleInboundReply("+14805550144", "YES");
  const saved = (await getIecRepository().read()).candidates[0];
  assert.equal(saved?.confirmationStatus, "pending");
  assert.equal(saved?.lastReplyText, "YES");
});
