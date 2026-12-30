import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

process.env.TEAM_PASSCODE = "tempe-mesa";
process.env.BOARD_FILE = path.join(mkdtempSync(path.join(tmpdir(), "iec-sel-board-")), "board.json");
process.env.IEC_FILE = path.join(mkdtempSync(path.join(tmpdir(), "iec-sel-")), "iec.json");

import { POST as POST_CANDIDATE } from "../app/api/iec/candidates/route";
import { POST as POST_TEXT } from "../app/api/iec/candidates/text/route";
import { sendSelectedIecTexts } from "./iecSelectedSend";
import {
  assertSelectedText,
  iecSelectedTextingOn,
  renderSelectedText,
  selectedTextWarning,
} from "./iecSelectedText";
import { resetIecRepositoryForTests, getIecRepository } from "./iecStore";
import { resetRepositoryForTests } from "./store";
import { setWhippyClientForTests } from "./whippy";

const passcode = { "content-type": "application/json", "x-team-passcode": "tempe-mesa" };

test("selected texts fill {first name} and fall back to Hi there", () => {
  assert.equal(renderSelectedText("Hi {first name}, class is at 10.", "Avery"), "Hi Avery, class is at 10.");
  assert.equal(renderSelectedText("Hi {first name}, class is at 10.", ""), "Hi Hi there, class is at 10.");
  assert.equal(renderSelectedText("{first name}", "  "), "Hi there");
  assert.match(selectedTextWarning("x".repeat(161)) ?? "", /warning past 160/);
  assert.match(selectedTextWarning("Hi 🎉") ?? "", /No emoji/);
  assert.throws(() => assertSelectedText("Hi 🎉"), /no emoji/);
  assert.equal(iecSelectedTextingOn({}), false);
  assert.equal(iecSelectedTextingOn({ IEC_TEXTING_ENABLED: "true" }), true);
  assert.equal(iecSelectedTextingOn({ IEC_TEXTING_ENABLED: "true", TEXTING_MODE: "off" }), false);
});

test("selected IEC texts stay off unless IEC_TEXTING_ENABLED is true", async () => {
  resetRepositoryForTests();
  resetIecRepositoryForTests();
  delete process.env.IEC_TEXTING_ENABLED;
  let sends = 0;
  setWhippyClientForTests({
    async listChannels() {
      return [{ id: "ch", name: "Mesa", phone: "+14805550000" }];
    },
    async sendSms() {
      sends += 1;
      return { id: "msg-off" };
    },
  });

  const created = await POST_CANDIDATE(
    new Request("http://local/api/iec/candidates", {
      method: "POST",
      headers: passcode,
      body: JSON.stringify({
        firstName: "Avery",
        lastName: "Sample",
        phone: "4805550101",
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

  const denied = await POST_TEXT(
    new Request("http://local/api/iec/candidates/text", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: [id], message: "Hi {first name}", confirm: true }),
    }),
  );
  assert.equal(denied.status, 401);

  const off = await POST_TEXT(
    new Request("http://local/api/iec/candidates/text", {
      method: "POST",
      headers: passcode,
      body: JSON.stringify({ ids: [id], message: "Hi {first name}", confirm: true }),
    }),
  );
  const offBody = (await off.json()) as { error?: string };
  assert.equal(off.status, 409);
  assert.equal(offBody.error, "IEC texting is off");
  assert.equal(sends, 0);

  process.env.IEC_TEXTING_ENABLED = "true";
  process.env.TEXTING_MODE = "live";
  process.env.WHIPPY_CHANNEL_ID = "ch";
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
  const result = await sendSelectedIecTexts({
    ids: [person.id],
    message: "Hi {first name}, see you at class.",
    now: noonPhoenix,
  });
  assert.equal(result.sent, 1);
  assert.equal(sends, 1);
  assert.equal(sentBodies[0], "Hi Avery, see you at class.");

  await assert.rejects(
    () => sendSelectedIecTexts({ ids: [person.id], message: "Hi {first name}", now: new Date("2026-12-30T05:00:00.000Z") }),
    /8 AM to 9 PM/,
  );

  setWhippyClientForTests(null);
  delete process.env.IEC_TEXTING_ENABLED;
  delete process.env.TEXTING_MODE;
});
