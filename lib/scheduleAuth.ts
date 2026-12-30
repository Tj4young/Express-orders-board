import { timingSafeEqual } from "crypto";

import { BoardError } from "./board";
import { passcodeMatches } from "./passcode";

function safeEqual(given: string, expected: string): boolean {
  const left = Buffer.from(given);
  const right = Buffer.from(expected);
  if (left.length !== right.length) {
    timingSafeEqual(right, right);
    return false;
  }
  return timingSafeEqual(left, right);
}

export function schedulerToken(): string {
  return process.env.SCHEDULER_TOKEN?.trim() ?? "";
}

export function bearerToken(header: string | null): string {
  if (!header) return "";
  const match = /^Bearer\s+(\S+)/i.exec(header.trim());
  return match?.[1] ?? "";
}

export function requireSchedulerToken(request: Request): void {
  const expected = schedulerToken();
  if (!expected) {
    throw new BoardError(
      "SCHEDULER_TOKEN is not set on the server yet. Add it in the Vercel project settings, then redeploy.",
      503,
    );
  }
  if (!safeEqual(bearerToken(request.headers.get("authorization")), expected)) {
    throw new BoardError("That scheduler token didn't match.", 401);
  }
}

/** Bot token or the team passcode. Used for slot lists staff also need when rescheduling. */
export function requireSchedulerOrPasscode(request: Request): void {
  const expectedToken = schedulerToken();
  const givenToken = bearerToken(request.headers.get("authorization"));
  if (expectedToken && givenToken && safeEqual(givenToken, expectedToken)) return;

  const passcode = process.env.TEAM_PASSCODE?.trim() ?? "";
  if (passcode && passcodeMatches(request.headers.get("x-team-passcode"), passcode)) return;

  if (!expectedToken && !passcode) {
    throw new BoardError("SCHEDULER_TOKEN or TEAM_PASSCODE must be set before using the scheduler.", 503);
  }
  throw new BoardError("That scheduler token or passcode didn't match.", 401);
}
