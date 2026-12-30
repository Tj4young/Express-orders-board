import { BoardError } from "@/lib/board";
import { fail, ok, requireEditor } from "@/lib/http";
import { assertMatchesPushToken } from "@/lib/matchesAuth";
import { orderAcceptsMatches, parseMatchCsv, parseMatchPush, viewForOrder } from "@/lib/matches";
import { getMatchesRepository } from "@/lib/matchesStore";
import { getRepository } from "@/lib/store";

export const dynamic = "force-dynamic";

async function readPush(request: Request): Promise<ReturnType<typeof parseMatchPush>> {
  const url = new URL(request.url);
  const contentType = request.headers.get("content-type") ?? "";
  const raw = await request.text();
  if (!raw.trim()) throw new BoardError("The match list was empty.");
  const csv =
    contentType.includes("text/csv") ||
    contentType.includes("application/csv") ||
    (Boolean(url.searchParams.get("orderId")) && !raw.trim().startsWith("{"));
  if (csv) {
    const orderId = url.searchParams.get("orderId") ?? "";
    const source = url.searchParams.get("source") ?? "csv";
    return parseMatchCsv(raw, orderId, source);
  }
  try {
    return parseMatchPush(JSON.parse(raw) as unknown);
  } catch (error) {
    if (error instanceof BoardError) throw error;
    throw new BoardError("The match list was not valid JSON.");
  }
}

export async function POST(request: Request) {
  try {
    assertMatchesPushToken(request.headers.get("authorization"));
    const input = await readPush(request);
    const board = await getRepository().read();
    const order = board.orders.find((item) => item.id === input.orderId);
    if (!order) throw new BoardError("That order is not on the board.", 404);
    if (!orderAcceptsMatches(order)) {
      return ok({ ok: true, ignored: true, reason: "That order is filled or closed." });
    }
    const list = await getMatchesRepository().replaceList(input);
    return ok({ ok: true, ignored: false, orderId: list.orderId, count: list.candidates.length, source: list.source });
  } catch (error) {
    return fail(error);
  }
}

export async function GET(request: Request) {
  try {
    requireEditor(request);
    const orderId = new URL(request.url).searchParams.get("orderId") ?? "";
    if (!orderId) throw new BoardError("Choose an order.");
    const board = await getRepository().read();
    const order = board.orders.find((item) => item.id === orderId);
    if (!order) throw new BoardError("That order is not on the board.", 404);
    const list = await getMatchesRepository().getList(orderId);
    if (!list) return ok({ list: null, orderId, count: 0 });
    return ok({ list: viewForOrder(list, order), count: list.candidates.length });
  } catch (error) {
    return fail(error);
  }
}
