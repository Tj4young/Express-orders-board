import { BoardError } from "@/lib/board";
import { sendSelectedIecTexts } from "@/lib/iecSelectedSend";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireEditor(request);
    const body = (await readJson(request)) as { ids?: unknown; message?: unknown; confirm?: unknown };
    if (body.confirm !== true) throw new BoardError("Confirm the selected text before sending.");
    if (typeof body.message !== "string") throw new BoardError("Write the text first.");
    if (!Array.isArray(body.ids) || body.ids.some((id) => typeof id !== "string")) {
      throw new BoardError("Select at least one person.");
    }
    return ok(await sendSelectedIecTexts({ ids: body.ids, message: body.message }));
  } catch (error) {
    return fail(error);
  }
}
