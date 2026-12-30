import assert from "node:assert/strict";
import test from "node:test";

import { BoardError } from "./board";
import { PLAN_LIMIT_CODE, PLAN_LIMIT_MESSAGE, redisCommand } from "./kvStore";

const env = { url: "https://example.upstash.io", token: "secret-token-value" };

test("redisCommand logs upstream status and plan-limit text without the token", async () => {
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const logs: unknown[][] = [];
  console.error = (...args: unknown[]) => {
    logs.push(args);
  };
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: "ERR This database has reached current Fixed plan limits" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    })) as typeof fetch;

  try {
    await assert.rejects(
      () => redisCommand(env, ["GET", "express-iec-pipeline:v1"]),
      (error: unknown) => {
        assert.ok(error instanceof BoardError);
        assert.equal(error.status, 503);
        assert.equal(error.code, PLAN_LIMIT_CODE);
        assert.equal(error.message, PLAN_LIMIT_MESSAGE);
        return true;
      },
    );
    const serialized = JSON.stringify(logs);
    assert.match(serialized, /403/);
    assert.match(serialized, /Fixed plan limits/);
    assert.equal(serialized.includes(env.token), false);
    assert.equal(serialized.includes("Bearer"), false);
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
  }
});

test("redisCommand still treats a generic upstream failure as a 503", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("nope", { status: 500 })) as typeof fetch;
  try {
    await assert.rejects(
      () => redisCommand(env, ["GET", "express-orders-board:v1"]),
      (error: unknown) => {
        assert.ok(error instanceof BoardError);
        assert.equal(error.status, 503);
        assert.equal(error.code, undefined);
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
