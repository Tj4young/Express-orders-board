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

export function requireImportAuth(request: Request): void {
  const passcode = process.env.TEAM_PASSCODE?.trim() ?? "";
  const headerPasscode = request.headers.get("x-team-passcode");
  if (passcode && passcodeMatches(headerPasscode, passcode)) return;

  const importToken = process.env.IMPORT_TOKEN?.trim() ?? "";
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (importToken && bearer && safeEqual(bearer, importToken)) return;

  if (!passcode && !importToken) {
    throw new BoardError("TEAM_PASSCODE or IMPORT_TOKEN must be set before importing.", 503);
  }
  throw new BoardError("That passcode or import token didn't match.", 401);
}
