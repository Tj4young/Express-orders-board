import { BoardError } from "./board";
import { passcodeMatches } from "./passcode";

export function expectedMatchesPushToken(): string {
  return process.env.MATCHES_PUSH_TOKEN?.trim() ?? "";
}

export function bearerToken(header: string | null): string {
  if (!header) return "";
  const match = /^Bearer\s+(\S+)/i.exec(header.trim());
  return match?.[1] ?? "";
}

export function assertMatchesPushToken(header: string | null): void {
  const expected = expectedMatchesPushToken();
  if (!expected) {
    throw new BoardError(
      "MATCHES_PUSH_TOKEN is not set on the server yet. Add it in the Vercel project settings, then redeploy.",
      503,
    );
  }
  if (!passcodeMatches(bearerToken(header), expected)) {
    throw new BoardError("That match push token didn't match.", 401);
  }
}
