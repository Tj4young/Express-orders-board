import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

process.env.TEAM_PASSCODE = "tempe-mesa";
process.env.MATCHES_PUSH_TOKEN = "push-secret-token";
process.env.BOARD_FILE = path.join(mkdtempSync(path.join(tmpdir(), "match-board-")), "board.json");
process.env.MATCHES_FILE = path.join(mkdtempSync(path.join(tmpdir(), "match-lists-")), "matches.json");
process.env.IEC_FILE = path.join(mkdtempSync(path.join(tmpdir(), "match-iec-")), "iec.json");
process.env.TEXTING_MODE = "live";
process.env.WHIPPY_TEMPE_API_KEY = "tempe-key";
process.env.WHIPPY_TEMPE_CHANNEL_ID = "+14805550001";
process.env.WHIPPY_API_KEY = "mesa-key";
process.env.WHIPPY_CHANNEL_ID = "+14805550002";

import { GET as GET_BOARD } from "../app/api/board/route";
import { POST as POST_ORDER } from "../app/api/orders/route";
import { GET, POST } from "../app/api/matches/route";
import { POST as POST_WEBHOOK } from "../app/api/iec/whippy-webhook/route";
import {
  applyMatchReply,
  assertMatchSegment,
  classifyMatchReply,
  createInitialMatchesState,
  defaultMatchMessage,
  parseMatchCsv,
  parseMatchPush,
  recordMatchSend,
  replaceOrderList,
} from "./matches";
import { sendMatchTexts } from "./matchesSend";
import { getMatchesRepository, resetMatchesRepositoryForTests } from "./matchesStore";
import { officeWhippyConfig } from "./officeWhippy";
import { resetIecRepositoryForTests } from "./iecStore";
import { getRepository, resetRepositoryForTests } from "./store";
import { setWhippyClientForTests } from "./whippy";
import type { OrderInput } from "./types";

const token = { authorization: "Bearer push-secret-token", "content-type": "application/json" };
const passcode = { "content-type": "application/json", "x-team-passcode": "tempe-mesa" };

function orderInput(overrides: Partial<OrderInput> = {}): OrderInput {
  return {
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
    ...overrides,
  };
}

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    rank: 1,
    firstName: "Avery",
    lastName: "Sample",
    phone: "4805550101",
    tier: "A",
    reason: "FAKE forklift experience",
    recentlyTexted: false,
    lastTextedAt: null,
    q4Id: "q4-fake-1",
    ...overrides,
  };
}

function resetFiles() {
  rmSync(process.env.BOARD_FILE as string, { force: true });
  rmSync(process.env.MATCHES_FILE as string, { force: true });
  rmSync(process.env.IEC_FILE as string, { force: true });
  resetRepositoryForTests();
  resetMatchesRepositoryForTests();
  resetIecRepositoryForTests();
}

async function createTempeOrder(): Promise<string> {
  resetFiles();
  const created = await POST_ORDER(
    new Request("http://local/api/orders", {
      method: "POST",
      headers: passcode,
      body: JSON.stringify(orderInput()),
    }),
  );
  const body = (await created.json()) as { state?: { orders: { id: string }[] }; error?: string };
  assert.equal(created.status, 201, body.error);
  return body.state?.orders[0]?.id as string;
}

test("JSON and CSV match lists parse, normalize phones, and reject a 21st candidate", () => {
  const parsed = parseMatchPush({
    orderId: "ord-1",
    generatedAt: "2026-12-30T17:00:00.000Z",
    source: "Matchin Mike",
    candidates: [candidate(), candidate({ rank: 2, phone: "(480) 555-0102", firstName: "Blair" })],
  });
  assert.equal(parsed.candidates[0]?.phone, "+14805550101");
  assert.equal(parsed.candidates[1]?.phone, "+14805550102");

  const csv = parseMatchCsv(
    "Rank,First Name,Last Name,Phone,Tier,Reason,Recently texted,Last texted at,Q4 ID\n1,Casey,Sample,4805550103,B,FAKE warehouse,yes,2026-12-29T18:00:00.000Z,q4-fake-3\n",
    "ord-1",
  );
  assert.equal(csv.candidates[0]?.firstName, "Casey");
  assert.equal(csv.candidates[0]?.recentlyTexted, true);
  assert.equal(csv.candidates[0]?.q4Id, "q4-fake-3");

  assert.throws(
    () =>
      parseMatchPush({
        orderId: "ord-1",
        generatedAt: "2026-12-30T17:00:00.000Z",
        source: "Matchin Mike",
        candidates: Array.from({ length: 21 }, (_, index) => candidate({ rank: Math.min(index + 1, 20), phone: `48055501${String(index).padStart(2, "0")}` })),
      }),
    /at most 20/,
  );
});

test("replacing a list keeps replies for phones that stay", () => {
  const first = parseMatchPush({
    orderId: "ord-1",
    generatedAt: "2026-12-30T17:00:00.000Z",
    source: "Matchin Mike",
    candidates: [candidate(), candidate({ rank: 2, phone: "4805550102", firstName: "Blair" })],
  });
  let state = replaceOrderList(createInitialMatchesState(), first, new Date("2026-12-30T17:00:00.000Z")).state;
  state = recordMatchSend(state, "ord-1", "+14805550101", "Hi Avery", new Date("2026-12-30T18:00:00.000Z"));
  state = applyMatchReply(state, "+14805550101", "YES", new Date("2026-12-30T18:05:00.000Z")).state;
  const second = parseMatchPush({
    orderId: "ord-1",
    generatedAt: "2026-12-30T19:00:00.000Z",
    source: "Matchin Mike",
    candidates: [candidate({ reason: "FAKE updated reason" }), candidate({ rank: 2, phone: "4805550199", firstName: "Drew" })],
  });
  const replaced = replaceOrderList(state, second, new Date("2026-12-30T19:00:00.000Z")).list;
  const avery = replaced.candidates.find((person) => person.phone === "+14805550101");
  const drew = replaced.candidates.find((person) => person.phone === "+14805550199");
  assert.equal(avery?.bucket, "interested");
  assert.equal(avery?.lastReplyText, "YES");
  assert.equal(avery?.reason, "FAKE updated reason");
  assert.equal(drew?.bucket, "no_reply");
  assert.equal(drew?.lastReplyText, null);
});

test("reply classification table and STOP sets do-not-text", () => {
  const rows: Array<[string, string]> = [
    ["YES", "interested"],
    ["Y", "interested"],
    ["yes!", "interested"],
    ["interested", "interested"],
    ["2pm", "interested"],
    ["tomorrow at 10", "interested"],
    ["What time?", "interested"],
    ["Can I come tomorrow", "interested"],
    ["no", "not_interested"],
    ["nope", "not_interested"],
    ["not interested", "not_interested"],
    ["STOP", "not_interested"],
    ["unsubscribe", "not_interested"],
    ["wrong number", "not_interested"],
    ["who is this", "needs_look"],
  ];
  for (const [text, bucket] of rows) assert.equal(classifyMatchReply(text), bucket, text);

  const pushed = parseMatchPush({
    orderId: "ord-1",
    generatedAt: "2026-12-30T17:00:00.000Z",
    source: "Matchin Mike",
    candidates: [candidate()],
  });
  let state = replaceOrderList(createInitialMatchesState(), pushed, new Date()).state;
  state = recordMatchSend(state, "ord-1", "+14805550101", "Hi Avery", new Date("2026-12-30T18:00:00.000Z"));
  const stopped = applyMatchReply(state, "4805550101", "STOP", new Date("2026-12-30T18:10:00.000Z"));
  assert.equal(stopped.stop, true);
  assert.equal(stopped.bucket, "not_interested");
  assert.ok(stopped.state.doNotText["4805550101"]);
});

test("default match text stays in one GSM-7 segment and blocks emoji or overflow", () => {
  const text = defaultMatchMessage({
    firstName: "Avery",
    position: "Machine Operator",
    city: "Tempe",
    pay: "$18/hr",
  });
  assert.equal(assertMatchSegment(text), text);
  assert.ok(text.length <= 160);
  assert.throws(() => assertMatchSegment(`${text} ${"more ".repeat(20)}`), /limit is 160/);
  assert.throws(() => assertMatchSegment("Hi Avery 👋"), /GSM-7/);
});

test("office channel routing uses Tempe and Mesa Whippy vars", () => {
  assert.equal(officeWhippyConfig("tempe").apiKey, "tempe-key");
  assert.equal(officeWhippyConfig("tempe").channelId, "+14805550001");
  assert.equal(officeWhippyConfig("mesa").apiKey, "mesa-key");
  assert.equal(officeWhippyConfig("mesa").channelId, "+14805550002");
});

test("intake auth, validation, CSV, unknown orders, and public board stay separate", async () => {
  const orderId = await createTempeOrder();

  const denied = await POST(
    new Request("http://local/api/matches", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        orderId,
        generatedAt: "2026-12-30T17:00:00.000Z",
        source: "Matchin Mike",
        candidates: [candidate()],
      }),
    }),
  );
  assert.equal(denied.status, 401);

  const bad = await POST(
    new Request("http://local/api/matches", {
      method: "POST",
      headers: token,
      body: JSON.stringify({ orderId, generatedAt: "nope", source: "Matchin Mike", candidates: [candidate()] }),
    }),
  );
  assert.equal(bad.status, 400);

  const missing = await POST(
    new Request("http://local/api/matches", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        orderId: "missing-order",
        generatedAt: "2026-12-30T17:00:00.000Z",
        source: "Matchin Mike",
        candidates: [candidate()],
      }),
    }),
  );
  assert.equal(missing.status, 404);

  const saved = await POST(
    new Request("http://local/api/matches", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        orderId,
        generatedAt: "2026-12-30T17:00:00.000Z",
        source: "Matchin Mike",
        candidates: [candidate(), candidate({ rank: 2, phone: "4805550102", firstName: "Blair" })],
      }),
    }),
  );
  const savedBody = (await saved.json()) as { count?: number; error?: string };
  assert.equal(saved.status, 200, savedBody.error);
  assert.equal(savedBody.count, 2);

  const csv = await POST(
    new Request(`http://local/api/matches?orderId=${orderId}`, {
      method: "POST",
      headers: { authorization: "Bearer push-secret-token", "content-type": "text/csv" },
      body: "rank,first name,last name,phone,tier,reason,recently texted,last texted at,q4 id\n1,Avery,Sample,4805550101,A,FAKE kept,false,,q4-fake-1\n",
    }),
  );
  assert.equal(csv.status, 200);

  const locked = await GET(new Request(`http://local/api/matches?orderId=${orderId}`));
  assert.equal(locked.status, 401);

  const opened = await GET(new Request(`http://local/api/matches?orderId=${orderId}`, { headers: passcode }));
  const openedBody = (await opened.json()) as { list?: { candidates: { phone: string }[] } };
  assert.equal(opened.status, 200);
  assert.equal(openedBody.list?.candidates[0]?.phone, "+14805550101");

  const board = await GET_BOARD();
  const boardBody = (await board.json()) as Record<string, unknown>;
  assert.equal("lists" in boardBody, false);
  assert.equal(JSON.stringify(boardBody).includes("4805550101"), false);
  assert.equal(JSON.stringify(boardBody).includes("+14805550101"), false);
});

test("filled orders ignore a pushed list", async () => {
  const orderId = await createTempeOrder();
  const repo = getRepository();
  await repo.fill(orderId, "increment", "rec_ivonne");
  await repo.fill(orderId, "increment", "rec_ivonne");
  const ignored = await POST(
    new Request("http://local/api/matches", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        orderId,
        generatedAt: "2026-12-30T17:00:00.000Z",
        source: "Matchin Mike",
        candidates: [candidate()],
      }),
    }),
  );
  const body = (await ignored.json()) as { ignored?: boolean };
  assert.equal(ignored.status, 200);
  assert.equal(body.ignored, true);
});

test("no double send within 24h, DNT is honored, and each office uses its channel", async () => {
  resetFiles();
  const boardRepo = getRepository();
  await boardRepo.createOrder(orderInput());
  await boardRepo.createOrder(orderInput({ office: "mesa", recruiterId: "rec_alex", client: "FAKE Mesa Client" }));
  const board = await boardRepo.read();
  const tempeId = board.orders.find((order) => order.office === "tempe")?.id as string;
  const mesaId = board.orders.find((order) => order.office === "mesa")?.id as string;

  await getMatchesRepository().replaceList(
    parseMatchPush({
      orderId: tempeId,
      generatedAt: "2026-12-30T17:00:00.000Z",
      source: "Matchin Mike",
      candidates: [candidate()],
    }),
  );
  await getMatchesRepository().replaceList(
    parseMatchPush({
      orderId: mesaId,
      generatedAt: "2026-12-30T17:00:00.000Z",
      source: "Mesa Mike",
      candidates: [candidate({ phone: "4805550188", firstName: "Eden" })],
    }),
  );

  const sends: { from: string; to: string; body: string }[] = [];
  setWhippyClientForTests({
    async listChannels() {
      return [];
    },
    async sendSms(input) {
      sends.push(input);
      return { id: `msg-${sends.length}` };
    },
  });

  const noon = new Date("2026-12-30T19:00:00.000Z");
  const first = await sendMatchTexts({
    orderId: tempeId,
    phones: ["+14805550101"],
    body: "{Hi first|Hi there}, Express here! {position} in {city}, {pay}. Interested? Reply YES. Pls don't call office",
    now: noon,
  });
  assert.equal(first.sent, 1);
  assert.equal(sends[0]?.from, "+14805550001");

  const second = await sendMatchTexts({
    orderId: tempeId,
    phones: ["+14805550101"],
    body: "Hi Avery, Express here! Machine Operator in Tempe, $18/hr. Interested? Reply YES. Pls don't call office",
    now: noon,
  });
  assert.equal(second.sent, 0);
  assert.equal(second.results[0]?.reason, "Already texted in the last 24 hours.");

  const mesaSend = await sendMatchTexts({
    orderId: mesaId,
    phones: ["+14805550188"],
    body: "Hi Eden, Express here! Machine Operator in Mesa, $18/hr. Interested? Reply YES. Pls don't call office",
    now: noon,
  });
  assert.equal(mesaSend.sent, 1);
  assert.equal(sends[1]?.from, "+14805550002");

  await getMatchesRepository().markDoNotText("+14805550101", "STOP");
  const blocked = await sendMatchTexts({
    orderId: tempeId,
    phones: ["+14805550101"],
    body: "Hi Avery, Express here! Machine Operator in Tempe, $18/hr. Interested? Reply YES. Pls don't call office",
    resend: true,
    now: noon,
  });
  assert.equal(blocked.results[0]?.reason, "Do not text.");
  setWhippyClientForTests(null);
});

test("inbound STOP on the Whippy webhook marks do-not-text and still handles IEC", async () => {
  process.env.WHIPPY_WEBHOOK_SECRET = "hook-secret";
  const orderId = await createTempeOrder();
  await POST(
    new Request("http://local/api/matches", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        orderId,
        generatedAt: "2026-12-30T17:00:00.000Z",
        source: "Matchin Mike",
        candidates: [candidate()],
      }),
    }),
  );
  await getMatchesRepository().recordSend(orderId, "+14805550101", "Hi Avery", new Date("2026-12-30T18:00:00.000Z"));
  const response = await POST_WEBHOOK(
    new Request("http://local/api/iec/whippy-webhook?secret=hook-secret", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        event: "message.created",
        data: { direction: "INBOUND", from: "+14805550101", body: "STOP" },
      }),
    }),
  );
  assert.equal(response.status, 200);
  const state = await getMatchesRepository().read();
  assert.ok(state.doNotText["4805550101"]);
  assert.equal(state.lists[orderId]?.candidates[0]?.bucket, "not_interested");
});
