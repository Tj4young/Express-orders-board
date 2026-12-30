import { BoardError } from "@/lib/board";
import { runIecCron } from "@/lib/iecSend";
import { fail, ok } from "@/lib/http";

export const dynamic = "force-dynamic";

function assertCron(request: Request) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (!secret) throw new BoardError("CRON_SECRET is not set.", 503);
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
  const query = new URL(request.url).searchParams.get("secret") ?? "";
  if (bearer !== secret && query !== secret) throw new BoardError("That cron secret didn't match.", 401);
}

export async function GET(request: Request) {
  try {
    assertCron(request);
    return ok(await runIecCron());
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  return GET(request);
}
