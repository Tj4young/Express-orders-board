import { createHmac, timingSafeEqual } from "crypto";

import { BoardError } from "../board";
import type { PendingWrite } from "./types";

function signingSecret(): string {
  const passcode = process.env.TEAM_PASSCODE?.trim() ?? "";
  if (passcode) return `assistant-confirm:${passcode}`;
  if (process.env.NODE_ENV !== "production") return "assistant-confirm:dev";
  throw new BoardError(
    "TEAM_PASSCODE is not set on the server yet. Add it in the Vercel project settings, then redeploy.",
    503,
  );
}

function encode(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function decode(value: string): string {
  return Buffer.from(value, "base64url").toString("utf8");
}

function sign(payload: string): string {
  return createHmac("sha256", signingSecret()).update(payload).digest("base64url");
}

export function signPendingWrite(pending: PendingWrite): string {
  const payload = encode(JSON.stringify(pending));
  return `${payload}.${sign(payload)}`;
}

export function readPendingWrite(token: string, now = Date.now()): PendingWrite {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) throw new BoardError("That confirmation is no longer valid.");
  const expected = sign(payload);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    throw new BoardError("That confirmation is no longer valid.");
  }
  let parsed: PendingWrite;
  try {
    parsed = JSON.parse(decode(payload)) as PendingWrite;
  } catch {
    throw new BoardError("That confirmation is no longer valid.");
  }
  if (!parsed || typeof parsed.tool !== "string" || typeof parsed.exp !== "number") {
    throw new BoardError("That confirmation is no longer valid.");
  }
  if (parsed.exp < now) throw new BoardError("That confirmation expired. Ask again.");
  return parsed;
}
