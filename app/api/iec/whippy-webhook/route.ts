import { BoardError } from "@/lib/board";
import { handleInboundReply } from "@/lib/iecSend";
import { getMatchesRepository } from "@/lib/matchesStore";
import { whippyApiKeys } from "@/lib/officeWhippy";
import { verifyWhippySignature } from "@/lib/whippyWebhook";
import { fail, ok } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const raw = await request.text();
    const url = new URL(request.url);
    const shared = process.env.WHIPPY_WEBHOOK_SECRET?.trim() ?? "";
    const querySecret = url.searchParams.get("secret") ?? "";
    const signature = request.headers.get("x-whippy-signature");
    const signed = whippyApiKeys().some((apiKey) => verifyWhippySignature(raw, signature, apiKey));
    const secretOk = Boolean(shared) && querySecret === shared;
    if (!signed && !secretOk) throw new BoardError("That webhook could not be verified.", 401);

    const payload = raw ? (JSON.parse(raw) as { event?: string; data?: { direction?: string; from?: string; body?: string } }) : {};
    if (payload.event && payload.event !== "message.created") return ok({ ok: true, ignored: true });
    if ((payload.data?.direction ?? "").toUpperCase() !== "INBOUND") return ok({ ok: true, ignored: true });
    const from = payload.data?.from ?? "";
    const body = payload.data?.body ?? "";
    if (!from || !body) return ok({ ok: true, ignored: true });
    const candidate = await handleInboundReply(from, body);
    const digits = from.replace(/\D/g, "").slice(-10);
    const matchHit = Object.values((await getMatchesRepository().read()).lists).some((list) =>
      list.candidates.some((person) => person.phone.replace(/\D/g, "").endsWith(digits)),
    );
    return ok({ ok: true, matched: Boolean(candidate) || matchHit });
  } catch (error) {
    return fail(error);
  }
}
