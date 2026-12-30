import { BoardError } from "@/lib/board";
import { fail, ok, readJson, requireEditor } from "@/lib/http";
import { sendMatchTexts } from "@/lib/matchesSend";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireEditor(request);
    const body = (await readJson(request)) as {
      orderId?: unknown;
      phones?: unknown;
      body?: unknown;
      resend?: unknown;
    };
    if (typeof body.orderId !== "string" || !body.orderId.trim()) throw new BoardError("Choose an order.");
    if (!Array.isArray(body.phones) || body.phones.some((phone) => typeof phone !== "string")) {
      throw new BoardError("Choose who to text.");
    }
    if (typeof body.body !== "string") throw new BoardError("Enter the text to send.");
    const result = await sendMatchTexts({
      orderId: body.orderId,
      phones: body.phones,
      body: body.body,
      resend: body.resend === true,
    });
    return ok(result);
  } catch (error) {
    return fail(error);
  }
}
