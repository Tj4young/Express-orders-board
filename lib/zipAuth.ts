import { timingSafeEqual } from "crypto";

import { BoardError } from "./board";

function safeEqual(given: string, expected: string): boolean {
  const left = Buffer.from(given);
  const right = Buffer.from(expected);
  if (left.length !== right.length) {
    timingSafeEqual(right, right);
    return false;
  }
  return timingSafeEqual(left, right);
}

export function zipImportToken(): string {
  return process.env.ZIP_IMPORT_TOKEN?.trim() || process.env.IMPORT_TOKEN?.trim() || "";
}

export function requireZipImportAuth(request: Request): void {
  const expected = zipImportToken();
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!expected) {
    throw new BoardError("ZIP_IMPORT_TOKEN or IMPORT_TOKEN must be set before importing ZipRecruiter applicants.", 503);
  }
  if (bearer && safeEqual(bearer, expected)) return;
  throw new BoardError("That ZipRecruiter import token didn't match.", 401);
}
