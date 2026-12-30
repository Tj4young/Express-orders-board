import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

process.env.TEAM_PASSCODE = "tempe-mesa";
process.env.BOARD_FILE = path.join(mkdtempSync(path.join(tmpdir(), "iec-sel-board-")), "board.json");
process.env.IEC_FILE = path.join(mkdtempSync(path.join(tmpdir(), "iec-sel-")), "iec.json");
process.env.IEC_STOP_FILE = path.join(mkdtempSync(path.join(tmpdir(), "iec-sel-stop-")), "stop.json");
process.env.MATCHES_FILE = path.join(mkdtempSync(path.join(tmpdir(), "iec-sel-matches-")), "matches.json");

import { POST as POST_CANDIDATE } from "../app/api/iec/candidates/route";
import { POST as BULK } from "../app/api/bulk-text/route";
import { sendBulkTexts } from "./bulkTextSend";
import { defaultBulkTemplate, renderBulkTemplate } from "./bulkText";
import { iecSelectedTextingOn } from "./iecSelectedText";
import { resetIecRepositoryForTests, getIecRepository } from "./iecStore";
import { resetRepositoryForTests } from "./store";
import { setWhippyClientForTests } from "./whippy";

const passcode = { "content-type": "application/json", "x-team-passcode": "tempe-mesa" };

test("IEC selected texts fill {first name} and fall back to Hi there", () => {
  assert.equal(defaultBulkTemplate("iec", "mesa"), "Hi {first name}, ");
  assert.equal(renderBulkTemplate("Hi {first name}, class is at 10.", "Avery"), "Hi Avery, class is at 10.");
  assert.equal(renderBulkTemplate("Hi {first name}, class is at 10.", ""), "Hi there, class is at 10.");
  assert.equal(iecSelectedTextingOn({}), false);
  assert.equal(iecSelectedTextingOn({ IEC_TEXTING_ENABLED: "true" }), true);
  assert.equal(iecSelectedTextingOn({ IEC_TEXTING_ENABLED: "true", TEXTING_MODE: "off" }), false);
});

test("IEC selected texts stay off unless IEC_TEXTING_ENABLED is true", async () => {
  resetRepositoryForTests();
  resetIecRepositoryForTests();
  process.env.IEC_TEXTING_ENABLED = "false";
  process.env.TEXTING_MODE = "live";
  process.env.WHIPPY_CHANNEL_ID = "+14805550000";
  process.env.WHIPPY_API_KEY = "key";
  let sends = 0;

  const created = await POST_CANDIDATE(
    new Request("http://local/api/iec/candidates", {
      method: "POST",
      headers: passcode,
      body: JSON.stringify({
        firstName: "Avery",
        lastName: "Sample",
        phone: "4805550198",
        office: "mesa",
        positionType: "admissions",
        recruiterId: "rec_alex",
        iecInterviewDate: "2026-12-31",
        iecInterviewTime: "10:00",
      }),
    }),
  );
  const createdBody = (await created.json()) as { candidate?: { id: string } };
  assert.equal(created.status, 201);
  const id = createdBody.candidate?.id as string;
  setWhippyClientForTests({
    async listChannels() {
      return [{ id: "ch", name: "Mesa", phone: "+14805550000" }];
    },
    async sendSms() {
      sends += 1;
      return { id: "msg-off" };
    },
  });

  const denied = await BULK(
    new Request("http://local/api/bulk-text", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ office: "mesa", list: "iec", ids: [id], body: "Hi {first name}", senderName: "Alex", action: "send", confirm: true }),
    }),
  );
  assert.equal(denied.status, 401);

  process.env.IEC_TEXTING_ENABLED = "false";
  const off = await BULK(
    new Request("http://local/api/bulk-text", {
      method: "POST",
      headers: passcode,
      body: JSON.stringify({ office: "mesa", list: "iec", ids: [id], body: "Hi {first name}", senderName: "Alex", action: "send", confirm: true }),
    }),
  );
  const offBody = (await off.json()) as { error?: string };
  assert.equal(off.status, 409);
  assert.equal(offBody.error, "IEC texting is off");
  assert.equal(sends, 0);

  process.env.IEC_TEXTING_ENABLED = "true";
  process.env.TEXTING_MODE = "live";
  process.env.WHIPPY_CHANNEL_ID = "+14805550000";
  process.env.WHIPPY_API_KEY = "key";
  const sentBodies: string[] = [];
  setWhippyClientForTests({
    async listChannels() {
      return [{ id: "ch", name: "Mesa", phone: "+14805550000" }];
    },
    async sendSms(input) {
      sends += 1;
      sentBodies.push(input.body);
      return { id: "msg-on" };
    },
  });
  const noonPhoenix = new Date("2026-12-30T19:00:00.000Z");
  const person = (await getIecRepository().read()).candidates[0]!;
  const result = await sendBulkTexts({
    office: "mesa",
    list: "iec",
    ids: [person.id],
    body: "Hi {first name}, see you at class.",
    senderName: "Alex",
    confirm: true,
    now: noonPhoenix,
    throttleMs: 0,
  });
  assert.equal(result.sent, 1);
  assert.equal(sends, 1);
  assert.equal(sentBodies[0], "Hi Avery, see you at class.");

  await assert.rejects(
    () =>
      sendBulkTexts({
        office: "mesa",
        list: "iec",
        ids: [person.id],
        body: "Hi {first name}",
        senderName: "Alex",
        confirm: true,
        now: new Date("2026-12-30T05:00:00.000Z"),
        throttleMs: 0,
      }),
    /8 AM to 9 PM/,
  );

  setWhippyClientForTests(null);
  delete process.env.IEC_TEXTING_ENABLED;
  delete process.env.TEXTING_MODE;
});
