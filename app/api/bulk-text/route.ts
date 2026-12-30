import { BoardError } from "@/lib/board";
import type { BulkTextList } from "@/lib/bulkText";
import { previewBulkText, sendBulkTexts } from "@/lib/bulkTextSend";
import { fail, ok, readJson, requireEditor } from "@/lib/http";
import { parseOfficeId } from "@/lib/zipApplicants";

export const dynamic = "force-dynamic";

const LISTS: BulkTextList[] = ["zip", "inquiries", "matches", "iec"];

function parseList(value: unknown): BulkTextList {
  if (typeof value === "string" && (LISTS as string[]).includes(value)) return value as BulkTextList;
  throw new BoardError("Choose ZipRecruiter, Inquiries, Matches, or IEC.");
}

function parseIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new BoardError("Choose who to text.");
  }
  return value.map((item) => item.trim()).filter(Boolean);
}

export async function POST(request: Request) {
  try {
    requireEditor(request);
    const body = (await readJson(request)) as {
      office?: unknown;
      list?: unknown;
      ids?: unknown;
      orderId?: unknown;
      body?: unknown;
      senderName?: unknown;
      overrideRecent?: unknown;
      action?: unknown;
      confirm?: unknown;
    };
    const office = parseOfficeId(body.office);
    const list = parseList(body.list);
    const ids = parseIds(body.ids);
    const orderId = typeof body.orderId === "string" ? body.orderId : undefined;
    const overrideRecent = body.overrideRecent === true;
    if (body.action === "preview") {
      return ok(await previewBulkText({ office, list, ids, orderId, overrideRecent }));
    }
    if (body.action !== "send") throw new BoardError("Preview or send the selected texts.");
    if (typeof body.body !== "string") throw new BoardError("Enter the text to send.");
    return ok(
      await sendBulkTexts({
        office,
        list,
        ids,
        orderId,
        body: body.body,
        senderName: typeof body.senderName === "string" ? body.senderName : "",
        overrideRecent,
        confirm: body.confirm === true,
      }),
    );
  } catch (error) {
    return fail(error);
  }
}
