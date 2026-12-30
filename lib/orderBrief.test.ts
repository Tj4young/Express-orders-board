import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

process.env.TEAM_PASSCODE = "tempe-mesa";
process.env.BOARD_FILE = path.join(mkdtempSync(path.join(tmpdir(), "brief-board-")), "board.json");
process.env.ORDER_BRIEF_FILE = path.join(mkdtempSync(path.join(tmpdir(), "brief-cache-")), "briefs.json");
delete process.env.XAI_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.ASSISTANT_DEMO;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.KV_REST_API_URL;

import { GET, POST } from "../app/api/orders/[id]/brief/route";
import { POST as POST_ORDER } from "../app/api/orders/route";
import { PATCH } from "../app/api/orders/[id]/route";
import type { LlmClient } from "./assistant/provider";
import {
  briefCacheKey,
  briefFromModel,
  companySearchUrl,
  fallbackPitch,
  safeCompanyWebsite,
  safePitch,
} from "./orderBrief";
import { setOrderBriefClientForTests } from "./orderBriefGenerate";
import { resetRepositoryForTests } from "./store";
import type { Order, OrderInput } from "./types";

const passcode = { "content-type": "application/json", "x-team-passcode": "tempe-mesa" };

function orderInput(overrides: Partial<OrderInput> = {}): OrderInput {
  return {
    office: "tempe",
    client: "Avnet",
    position: "Picker / Packer",
    payRate: "$18.75/hr",
    shift: "1st Shift",
    openings: 2,
    filled: 0,
    recruiterId: "rec_ivonne",
    dateOpened: "2026-12-20",
    notes: "Warehouse picker in Tempe",
    logo: null,
    ...overrides,
  };
}

function sampleOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: "ord-tempe-1",
    office: "tempe",
    client: "Avnet",
    position: "Picker / Packer",
    payRate: "$18.75/hr",
    shift: "1st Shift",
    openings: 2,
    filled: 0,
    recruiterId: "rec_ivonne",
    dateOpened: "2026-12-20",
    dateFilled: null,
    competitorFilledAt: null,
    notes: "",
    logo: null,
    example: false,
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    ...overrides,
  };
}

function resetFiles() {
  rmSync(process.env.BOARD_FILE as string, { force: true });
  rmSync(process.env.ORDER_BRIEF_FILE as string, { force: true });
  resetRepositoryForTests();
  setOrderBriefClientForTests(null);
}

async function createOrder(overrides: Partial<OrderInput> = {}): Promise<string> {
  resetFiles();
  const created = await POST_ORDER(
    new Request("http://local/api/orders", {
      method: "POST",
      headers: passcode,
      body: JSON.stringify(orderInput(overrides)),
    }),
  );
  const body = (await created.json()) as { state?: { orders: { id: string }[] }; error?: string };
  assert.equal(created.status, 201, body.error);
  return body.state?.orders[0]?.id as string;
}

function fakeClient(payload: Record<string, unknown>, calls: { count: number }): LlmClient {
  return {
    async complete() {
      calls.count += 1;
      return { content: JSON.stringify(payload), toolCalls: [] };
    },
  };
}

const GOOD_PAYLOAD = {
  companySummary:
    "Avnet is a global electronics distributor that supplies components and supply-chain services to manufacturers. The Tempe-area warehouse work supports that distribution business.",
  websiteUrl: "https://www.avnet.com",
  websiteConfident: true,
  idealCandidate: [
    "Warehouse picking or packing experience",
    "Able to stand and walk a full shift",
    "Comfortable with RF scanners or order tickets",
    "Reliable attendance on 1st shift",
  ],
  playbook: {
    screeningQuestions: [
      "Have you picked or packed warehouse orders before?",
      "Can you work 1st shift and stand for most of the day?",
      "Are you comfortable using a scanner or pick ticket?",
    ],
    dealBreakers: ["Cannot work 1st shift", "No warehouse experience and unwilling to learn"],
    sourcing: ["Indeed / ZipRecruiter: picker packer Tempe", "Related roles: warehouse associate, shipping clerk"],
    pitch: "We're hiring a Picker / Packer at Avnet, $18.75/hr, 1st Shift.",
  },
};

test("unsafe or unconfident websites fall back to a Google search for the company and city", () => {
  assert.equal(safeCompanyWebsite("https://www.avnet.com/us"), "https://www.avnet.com/us");
  assert.equal(safeCompanyWebsite("javascript:alert(1)"), null);
  assert.equal(safeCompanyWebsite("https://example.com"), null);
  assert.equal(safeCompanyWebsite("not a url"), null);

  const unsure = briefFromModel(
    JSON.stringify({
      ...GOOD_PAYLOAD,
      websiteUrl: "https://www.avnet.com",
      websiteConfident: false,
    }),
    sampleOrder(),
  );
  assert.equal(unsure.websiteKind, "search");
  assert.equal(unsure.websiteUrl, companySearchUrl("Avnet", "Tempe, AZ"));

  const invented = briefFromModel(
    JSON.stringify({
      ...GOOD_PAYLOAD,
      websiteUrl: "https://example.com/avnet",
      websiteConfident: true,
    }),
    sampleOrder(),
  );
  assert.equal(invented.websiteKind, "search");
});

test("cache keys stay office-specific and change when the job title changes", () => {
  const tempe = briefCacheKey("tempe", "ord-1", "Picker / Packer", "Avnet");
  const mesa = briefCacheKey("mesa", "ord-1", "Picker / Packer", "Avnet");
  const renamed = briefCacheKey("tempe", "ord-1", "Shipping Associate", "Avnet");
  assert.notEqual(tempe, mesa);
  assert.notEqual(tempe, renamed);
  assert.match(tempe, /^express-order-brief:v2:tempe:ord-1:/);
});

test("playbook stays job-specific and never keeps an invented pay rate", () => {
  const brief = briefFromModel(JSON.stringify(GOOD_PAYLOAD), sampleOrder());
  assert.equal(brief.playbook.screeningQuestions.length, 3);
  assert.match(brief.playbook.sourcing[0] ?? "", /Indeed/);
  assert.equal(brief.playbook.pitch, GOOD_PAYLOAD.playbook.pitch);

  assert.equal(
    safePitch("We're hiring a picker at $22/hr.", sampleOrder()),
    fallbackPitch(sampleOrder()),
  );
  assert.equal(
    safePitch("Great warehouse job paying $18.75/hr.", sampleOrder({ payRate: "" })),
    fallbackPitch(sampleOrder({ payRate: "" })),
  );
  assert.doesNotMatch(fallbackPitch(sampleOrder({ payRate: "" })), /\$/);

  assert.throws(
    () =>
      briefFromModel(
        JSON.stringify({
          ...GOOD_PAYLOAD,
          playbook: { screeningQuestions: ["Too short"], dealBreakers: [], sourcing: [] },
        }),
        sampleOrder(),
      ),
    /usable order brief/,
  );
});

test("the brief route needs the passcode, stays inside one office, and caches the first generation", async () => {
  const id = await createOrder();
  const calls = { count: 0 };
  setOrderBriefClientForTests(fakeClient(GOOD_PAYLOAD, calls));

  const locked = await GET(new Request(`http://local/api/orders/${id}/brief?office=tempe`), {
    params: Promise.resolve({ id }),
  });
  assert.equal(locked.status, 401);

  const crossed = await GET(new Request(`http://local/api/orders/${id}/brief?office=mesa`, { headers: passcode }), {
    params: Promise.resolve({ id }),
  });
  assert.equal(crossed.status, 404);

  const first = await GET(new Request(`http://local/api/orders/${id}/brief?office=tempe`, { headers: passcode }), {
    params: Promise.resolve({ id }),
  });
  const firstBody = (await first.json()) as {
    cached?: boolean;
    office?: string;
    websiteKind?: string;
    error?: string;
    playbook?: { screeningQuestions?: string[]; pitch?: string };
  };
  assert.equal(first.status, 200, firstBody.error);
  assert.equal(firstBody.cached, false);
  assert.equal(firstBody.office, "tempe");
  assert.equal(firstBody.websiteKind, "site");
  assert.equal(firstBody.playbook?.screeningQuestions?.length, 3);
  assert.match(firstBody.playbook?.pitch ?? "", /\$18\.75\/hr/);
  assert.equal(calls.count, 1);

  const second = await GET(new Request(`http://local/api/orders/${id}/brief?office=tempe`, { headers: passcode }), {
    params: Promise.resolve({ id }),
  });
  const secondBody = (await second.json()) as { cached?: boolean };
  assert.equal(second.status, 200);
  assert.equal(secondBody.cached, true);
  assert.equal(calls.count, 1);

  const refreshed = await POST(new Request(`http://local/api/orders/${id}/brief?office=tempe`, { method: "POST", headers: passcode }), {
    params: Promise.resolve({ id }),
  });
  const refreshedBody = (await refreshed.json()) as { cached?: boolean };
  assert.equal(refreshed.status, 200);
  assert.equal(refreshedBody.cached, false);
  assert.equal(calls.count, 2);
});

test("changing the job title regenerates the brief", async () => {
  const id = await createOrder();
  const calls = { count: 0 };
  setOrderBriefClientForTests(fakeClient(GOOD_PAYLOAD, calls));

  const first = await GET(new Request(`http://local/api/orders/${id}/brief?office=tempe`, { headers: passcode }), {
    params: Promise.resolve({ id }),
  });
  assert.equal(first.status, 200);
  assert.equal(calls.count, 1);

  const patched = await PATCH(
    new Request(`http://local/api/orders/${id}`, {
      method: "PATCH",
      headers: passcode,
      body: JSON.stringify(orderInput({ position: "Shipping Associate" })),
    }),
    { params: Promise.resolve({ id }) },
  );
  assert.equal(patched.status, 200);

  const next = await GET(new Request(`http://local/api/orders/${id}/brief?office=tempe`, { headers: passcode }), {
    params: Promise.resolve({ id }),
  });
  const body = (await next.json()) as { cached?: boolean; position?: string };
  assert.equal(next.status, 200);
  assert.equal(body.cached, false);
  assert.equal(body.position, "Shipping Associate");
  assert.equal(calls.count, 2);
});

test("a missing assistant key returns a clear error and does not invent a brief", async () => {
  const id = await createOrder();
  setOrderBriefClientForTests(null);
  const response = await GET(new Request(`http://local/api/orders/${id}/brief?office=tempe`, { headers: passcode }), {
    params: Promise.resolve({ id }),
  });
  const body = (await response.json()) as { error?: string };
  assert.equal(response.status, 503);
  assert.match(body.error ?? "", /not configured yet/);
});
