import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

process.env.TEAM_PASSCODE = "tempe-mesa";
process.env.ZIP_IMPORT_TOKEN = "zip-secret-token";
process.env.SCHEDULER_TOKEN = "scheduler-secret-token";
process.env.MATCHES_PUSH_TOKEN = "push-secret-token";
process.env.BOARD_FILE = path.join(mkdtempSync(path.join(tmpdir(), "bulk-board-")), "board.json");
process.env.MATCHES_FILE = path.join(mkdtempSync(path.join(tmpdir(), "bulk-matches-")), "matches.json");
process.env.IEC_FILE = path.join(mkdtempSync(path.join(tmpdir(), "bulk-iec-")), "iec.json");
process.env.IEC_PIPELINE_FILE = path.join(mkdtempSync(path.join(tmpdir(), "bulk-pipeline-")), "pipeline.json");
process.env.IEC_STOP_FILE = path.join(mkdtempSync(path.join(tmpdir(), "bulk-stop-")), "stop.json");
process.env.ZIP_FILE_TEMPE = path.join(mkdtempSync(path.join(tmpdir(), "bulk-zip-tempe-")), "zip.json");
process.env.ZIP_FILE_MESA = path.join(mkdtempSync(path.join(tmpdir(), "bulk-zip-mesa-")), "zip.json");
process.env.INQUIRY_FILE_TEMPE = path.join(mkdtempSync(path.join(tmpdir(), "bulk-inq-tempe-")), "inquiries.json");
process.env.INQUIRY_FILE_MESA = path.join(mkdtempSync(path.join(tmpdir(), "bulk-inq-mesa-")), "inquiries.json");
process.env.TEXTING_MODE = "live";
process.env.WHIPPY_TEMPE_API_KEY = "tempe-key";
process.env.WHIPPY_TEMPE_CHANNEL_ID = "+14805550001";
process.env.WHIPPY_API_KEY = "mesa-key";
process.env.WHIPPY_CHANNEL_ID = "+14805550002";
process.env.IEC_TEXTING_ENABLED = "false";

import { POST as BULK } from "../app/api/bulk-text/route";
import { GET as TEXTING_STATUS } from "../app/api/texting/status/route";
import { POST as ZIP_IMPORT } from "../app/api/zip/import/route";
import { POST as ADD_INQUIRY } from "../app/api/scheduler/inquiries/route";
import { POST as POST_ORDER } from "../app/api/orders/route";
import { POST as PUSH_MATCHES } from "../app/api/matches/route";
import {
  bulkMessageIssue,
  defaultBulkTemplate,
  previewBulkMessage,
  renderBulkTemplate,
  skipReasonForPerson,
} from "./bulkText";
import { previewBulkText, sendBulkTexts } from "./bulkTextSend";
import { resetIecRepositoryForTests } from "./iecStore";
import { getStopListStore, resetPipelineStoresForTests } from "./iecPipelineStore";
import { getInquiryRepository, resetInquiryStoresForTests } from "./inquiryStore";
import { getMatchesRepository, resetMatchesRepositoryForTests } from "./matchesStore";
import { officeBulkTextingStatus } from "./officeTexting";
import { resetRepositoryForTests } from "./store";
import { setWhippyClientForTests } from "./whippy";
import { getZipRepository, resetZipStoresForTests } from "./zipStore";
import type { OrderInput } from "./types";

const passcode = { "content-type": "application/json", "x-team-passcode": "tempe-mesa" };
const zipAuth = { authorization: "Bearer zip-secret-token", "content-type": "application/json" };
const scheduler = { authorization: "Bearer scheduler-secret-token", "content-type": "application/json" };
const noonPhoenix = new Date("2026-12-30T19:00:00.000Z");
const nightPhoenix = new Date("2026-12-31T05:30:00.000Z");

function resetAll() {
  resetRepositoryForTests();
  resetMatchesRepositoryForTests();
  resetIecRepositoryForTests();
  resetPipelineStoresForTests();
  resetZipStoresForTests();
  resetInquiryStoresForTests();
  rmSync(process.env.BOARD_FILE as string, { force: true });
  rmSync(process.env.MATCHES_FILE as string, { force: true });
  rmSync(process.env.IEC_FILE as string, { force: true });
  rmSync(process.env.IEC_PIPELINE_FILE as string, { force: true });
  rmSync(process.env.IEC_STOP_FILE as string, { force: true });
  rmSync(process.env.ZIP_FILE_TEMPE as string, { force: true });
  rmSync(process.env.ZIP_FILE_MESA as string, { force: true });
  rmSync(process.env.INQUIRY_FILE_TEMPE as string, { force: true });
  rmSync(process.env.INQUIRY_FILE_MESA as string, { force: true });
}

function mockWhippy(sent: Array<{ to: string; body: string; from: string }>) {
  setWhippyClientForTests({
    async listChannels() {
      return [
        { id: "tempe", name: "Tempe", phone: "+14805550001" },
        { id: "mesa", name: "Mesa", phone: "+14805550002" },
      ];
    },
    async sendSms(input) {
      sent.push(input);
      return { id: `msg-${sent.length}` };
    },
  });
}

async function importZip(office: "tempe" | "mesa", applicants: Array<Record<string, unknown>>) {
  const response = await ZIP_IMPORT(
    new Request("http://local/api/zip/import", {
      method: "POST",
      headers: zipAuth,
      body: JSON.stringify({ office, applicants }),
    }),
  );
  assert.equal(response.status, 200);
}

test("Zip, inquiry, and match templates fill first names and fall back to Hi there", () => {
  const zip = defaultBulkTemplate("zip", "tempe");
  assert.equal(
    zip,
    "Hi {first name}, Express Tempe here about your ZipRecruiter application. Still interested? Reply YES and we'll set up an interview.",
  );
  assert.equal(
    renderBulkTemplate(zip, "Riley"),
    "Hi Riley, Express Tempe here about your ZipRecruiter application. Still interested? Reply YES and we'll set up an interview.",
  );
  assert.match(renderBulkTemplate(zip, ""), /^Hi there,/);
  assert.equal(renderBulkTemplate(defaultBulkTemplate("zip", "mesa"), "Avery").includes("Express Mesa"), true);
  assert.equal(bulkMessageIssue("Hi Riley 🎉"), "Texts must use plain letters, with no emoji.");
  assert.equal(bulkMessageIssue("Please call the office."), "Texts must not tell people to call the office.");
  assert.equal(previewBulkMessage("Hi {first name}, thanks.", "A".repeat(160)).warning?.includes("160"), true);
  assert.equal(
    skipReasonForPerson(
      { doNotText: false, lastTextedAt: "2026-12-30T18:00:00.000Z" },
      { optedOut: false, overrideRecent: false, now: noonPhoenix },
    ),
    "Texted in the last 24 hours",
  );
  assert.equal(
    skipReasonForPerson(
      { doNotText: true, lastTextedAt: null },
      { optedOut: false, overrideRecent: true, now: noonPhoenix },
    ),
    "Opted out / do not text",
  );
});

test("TEXTING_MODE and office keys gate bulk texting without touching IEC_TEXTING_ENABLED", () => {
  const previous = process.env.TEXTING_MODE;
  process.env.TEXTING_MODE = "";
  process.env.IEC_TEXTING_ENABLED = "true";
  assert.equal(officeBulkTextingStatus("tempe").ready, false);
  assert.equal(officeBulkTextingStatus("tempe").reason, "Texting not set up yet");
  process.env.TEXTING_MODE = "live";
  assert.equal(officeBulkTextingStatus("tempe").ready, true);
  assert.equal(officeBulkTextingStatus("mesa").ready, true);
  process.env.TEXTING_MODE = previous;
  process.env.IEC_TEXTING_ENABLED = "false";
});

test("selected Zip texts stay on one office, skip STOP and recent sends, and log the sender", async () => {
  resetAll();
  const sent: Array<{ to: string; body: string; from: string }> = [];
  mockWhippy(sent);

  await importZip("mesa", [
    {
      name: "Riley Example",
      phone: "4805550144",
      email: "riley.example@example.com",
      jobId: "job-1",
      jobTitle: "Warehouse",
      location: "Mesa, AZ",
      appliedAt: "2026-12-29",
    },
    {
      name: "Jordan Example",
      phone: "4805550166",
      email: "jordan.example@example.com",
      jobId: "job-2",
      jobTitle: "Forklift",
      location: "Mesa, AZ",
      appliedAt: "2026-12-28",
    },
  ]);
  await importZip("tempe", [
    {
      name: "Taylor Example",
      phone: "4805550177",
      email: "taylor.example@example.com",
      jobId: "job-3",
      jobTitle: "CSR",
      location: "Tempe, AZ",
      appliedAt: "2026-12-29",
    },
  ]);

  const mesa = (await getZipRepository("mesa").read()).applicants;
  const riley = mesa.find((row) => row.phone === "+14805550144")!;
  const jordan = mesa.find((row) => row.phone === "+14805550166")!;
  await getStopListStore().add("+14805550166");

  const preview = await previewBulkText({
    office: "mesa",
    list: "zip",
    ids: [riley.id, jordan.id],
    now: noonPhoenix,
  });
  assert.equal(preview.count, 1);
  assert.equal(preview.skipped[0]?.reason, "Opted out / do not text");

  await assert.rejects(
    () =>
      sendBulkTexts({
        office: "mesa",
        list: "zip",
        ids: [riley.id],
        body: defaultBulkTemplate("zip", "mesa"),
        senderName: "Alex",
        confirm: false,
        now: noonPhoenix,
        throttleMs: 0,
      }),
    /Confirm the send/,
  );

  const first = await sendBulkTexts({
    office: "mesa",
    list: "zip",
    ids: [riley.id, jordan.id],
    body: defaultBulkTemplate("zip", "mesa"),
    senderName: "Alex",
    confirm: true,
    now: noonPhoenix,
    throttleMs: 0,
  });
  assert.equal(first.sent, 1);
  assert.equal(first.skipped.length, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.from, "+14805550002");
  assert.match(sent[0]?.body ?? "", /Hi Riley, Express Mesa/);
  const logged = (await getZipRepository("mesa").read()).applicants.find((row) => row.id === riley.id);
  assert.equal(logged?.lastTextedBy, "Alex");
  assert.equal(logged?.lastOutboundText?.includes("ZipRecruiter"), true);
  assert.ok(logged?.lastTextedAt);

  const again = await sendBulkTexts({
    office: "mesa",
    list: "zip",
    ids: [riley.id],
    body: defaultBulkTemplate("zip", "mesa"),
    senderName: "Alex",
    confirm: true,
    now: noonPhoenix,
    throttleMs: 0,
  });
  assert.equal(again.sent, 0);
  assert.equal(again.skipped[0]?.reason, "Texted in the last 24 hours");

  const tempe = (await getZipRepository("tempe").read()).applicants[0]!;
  await assert.rejects(
    () =>
      sendBulkTexts({
        office: "mesa",
        list: "zip",
        ids: [tempe.id],
        body: defaultBulkTemplate("zip", "mesa"),
        senderName: "Alex",
        confirm: true,
        now: noonPhoenix,
        throttleMs: 0,
      }),
    /None of those people are on this office's list/,
  );
  assert.equal((await getZipRepository("tempe").read()).applicants[0]?.lastTextedAt, null);

  await assert.rejects(
    () =>
      sendBulkTexts({
        office: "mesa",
        list: "zip",
        ids: [riley.id],
        body: defaultBulkTemplate("zip", "mesa"),
        senderName: "Alex",
        confirm: true,
        overrideRecent: true,
        now: nightPhoenix,
        throttleMs: 0,
      }),
    /8 AM to 9 PM/,
  );

  setWhippyClientForTests(null);
});

test("inquiry and match selected texts log sends and the API never sends without confirm", async () => {
  resetAll();
  const sent: Array<{ to: string; body: string; from: string }> = [];
  mockWhippy(sent);

  await ADD_INQUIRY(
    new Request("http://local/api/scheduler/inquiries", {
      method: "POST",
      headers: scheduler,
      body: JSON.stringify({
        office: "tempe",
        firstName: "Casey",
        lastName: "Sample",
        phone: "4805550108",
        source: "text_reply",
        replyText: "YES",
      }),
    }),
  );
  const inquiry = (await getInquiryRepository("tempe").read()).inquiries[0]!;
  const inquirySend = await sendBulkTexts({
    office: "tempe",
    list: "inquiries",
    ids: [inquiry.id],
    body: defaultBulkTemplate("inquiries", "tempe"),
    senderName: "Ivonne",
    confirm: true,
    now: noonPhoenix,
    throttleMs: 0,
  });
  assert.equal(inquirySend.sent, 1);
  assert.equal(sent[0]?.from, "+14805550001");
  assert.equal((await getInquiryRepository("tempe").read()).inquiries[0]?.lastTextedBy, "Ivonne");
  assert.equal((await getInquiryRepository("mesa").read()).inquiries.length, 0);

  const created = await POST_ORDER(
    new Request("http://local/api/orders", {
      method: "POST",
      headers: passcode,
      body: JSON.stringify({
        office: "tempe",
        client: "FAKE Sample Client",
        position: "Machine Operator",
        payRate: "$18/hr",
        shift: "1st Shift",
        openings: 2,
        filled: 0,
        recruiterId: "rec_ivonne",
        dateOpened: "2026-12-20",
        notes: "FAKE sample order",
        logo: null,
      } satisfies OrderInput),
    }),
  );
  const orderId = ((await created.json()) as { state: { orders: { id: string }[] } }).state.orders[0]!.id;
  const pushed = await PUSH_MATCHES(
    new Request("http://local/api/matches", {
      method: "POST",
      headers: { authorization: "Bearer push-secret-token", "content-type": "application/json" },
      body: JSON.stringify({
        orderId,
        generatedAt: "2026-12-30T17:00:00.000Z",
        source: "Matchin Mike",
        candidates: [
          {
            rank: 1,
            firstName: "Avery",
            lastName: "Sample",
            phone: "4805550101",
            tier: "A",
            reason: "FAKE",
            recentlyTexted: false,
            lastTextedAt: null,
            q4Id: "q4-fake-1",
          },
        ],
      }),
    }),
  );
  assert.equal(pushed.status, 200);
  const matchSend = await sendBulkTexts({
    office: "tempe",
    list: "matches",
    ids: ["+14805550101"],
    orderId,
    body: defaultBulkTemplate("matches", "tempe", { position: "Machine Operator" }),
    senderName: "Ivonne",
    confirm: true,
    now: noonPhoenix,
    throttleMs: 0,
  });
  assert.equal(matchSend.sent, 1);
  const person = (await getMatchesRepository().getList(orderId))?.candidates[0];
  assert.equal(person?.lastTextedBy, "Ivonne");
  assert.ok(person?.textedAt);

  const unconfirmed = await BULK(
    new Request("http://local/api/bulk-text", {
      method: "POST",
      headers: passcode,
      body: JSON.stringify({
        office: "tempe",
        list: "inquiries",
        ids: [inquiry.id],
        body: defaultBulkTemplate("inquiries", "tempe"),
        senderName: "Ivonne",
        action: "send",
      }),
    }),
  );
  assert.equal(unconfirmed.status, 400);

  const status = await TEXTING_STATUS(new Request("http://local/api/texting/status?office=tempe", { headers: passcode }));
  assert.equal(status.status, 200);
  assert.equal(((await status.json()) as { ready: boolean }).ready, true);

  const locked = await BULK(
    new Request("http://local/api/bulk-text", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ office: "tempe", list: "inquiries", ids: [inquiry.id], action: "preview" }),
    }),
  );
  assert.equal(locked.status, 401);

  setWhippyClientForTests(null);
});

test("missing TEXTING_MODE sends nothing", async () => {
  resetAll();
  const sent: Array<{ to: string; body: string; from: string }> = [];
  mockWhippy(sent);
  const previous = process.env.TEXTING_MODE;
  process.env.TEXTING_MODE = "";
  await importZip("mesa", [
    {
      name: "Riley Example",
      phone: "4805550144",
      email: "",
      jobId: "job-1",
      jobTitle: "Warehouse",
      location: "Mesa, AZ",
      appliedAt: "2026-12-29",
    },
  ]);
  const riley = (await getZipRepository("mesa").read()).applicants[0]!;
  await assert.rejects(
    () =>
      sendBulkTexts({
        office: "mesa",
        list: "zip",
        ids: [riley.id],
        body: defaultBulkTemplate("zip", "mesa"),
        senderName: "Alex",
        confirm: true,
        now: noonPhoenix,
        throttleMs: 0,
      }),
    /Texting not set up yet/,
  );
  assert.equal(sent.length, 0);
  process.env.TEXTING_MODE = previous;
  setWhippyClientForTests(null);
});
