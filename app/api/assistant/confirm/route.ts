import { BoardError } from "@/lib/board";
import { fail, ok, readJson, requireEditor } from "@/lib/http";
import { readPendingWrite } from "@/lib/assistant/confirm";
import { createRuntime, executeConfirmedWrite } from "@/lib/assistant/tools";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await readJson(request)) as { token?: unknown; decision?: unknown };
    const decision = body?.decision;
    if (decision !== "confirm" && decision !== "cancel") {
      throw new BoardError("Choose Confirm or Cancel.");
    }
    const token = typeof body.token === "string" ? body.token : "";
    const pending = readPendingWrite(token);
    if (decision === "cancel") {
      return ok({ cancelled: true, summary: pending.summary });
    }
    requireEditor(request);
    const runtime = await createRuntime();
    const result = await executeConfirmedWrite(runtime, pending);
    return ok({ confirmed: true, summary: pending.summary, result });
  } catch (error) {
    return fail(error);
  }
}
