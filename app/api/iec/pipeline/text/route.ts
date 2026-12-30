import { BoardError } from "@/lib/board";
import { previewBulkRecipients, sendPipelineBulk } from "@/lib/iecBulkSend";
import type { PipelineTab } from "@/lib/iecPipelineTypes";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const tab = (url.searchParams.get("tab") ?? "all") as PipelineTab | "all";
    const query = url.searchParams.get("q") ?? "";
    return ok(await previewBulkRecipients({ tab, query }));
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  try {
    requireEditor(request);
    const body = (await readJson(request)) as { message?: unknown; tab?: unknown; query?: unknown; confirm?: unknown };
    if (body.confirm !== true) throw new BoardError("Confirm the pipeline text before sending.");
    if (typeof body.message !== "string") throw new BoardError("Write the text first.");
    const tab = typeof body.tab === "string" ? (body.tab as PipelineTab | "all") : "all";
    const query = typeof body.query === "string" ? body.query : "";
    return ok(await sendPipelineBulk({ body: body.message, tab, query }));
  } catch (error) {
    return fail(error);
  }
}
