import { BoardError } from "@/lib/board";
import { handleInboundReply } from "@/lib/iecSend";
import { verifyWhippySignature } from "@/lib/whippyWebhook";
import { fail, ok } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const raw = await request.text();
    const url = new URL(request.url);
    const shared = process.env.WHIPPY_WEBHOOK_SECRET?.trim() ?? "";
    const querySecret = url.searchParams.get("secret") ?? "";
    const apiKey = process.env.WHIPPY_API_KEY?.trim() ?? "";
    const signed = verifyWhippySignature(raw, request.headers.get("x-whippy-signature"), apiKey);
    const secretOk = Boolean(shared) && querySecret === shared;
    if (!signed && !secretOk) throw new BoardError("That webhook could not be verified.", 401);

    const payload = raw ? (JSON.parse(raw) as { event?: string; data?: { direction?: string; from?: string; body?: string } }) : {};
    if (payload.event && payload.event !== "message.created") return ok({ ok: true, ignored: true });
    if ((payload.data?.direction ?? "").toUpperCase() !== "INBOUND") return ok({ ok: true, ignored: true });
    const from = payload.data?.from ?? "";
    const body = payload.data?.body ?? "";
    if (!from || !body) return ok({ ok: true, ignored: true });
    const candidate = await handleInboundReply(from, body);
    return ok({ ok: true, matched: Boolean(candidate) });
  } catch (error) {
    return fail(error);
  }
}
