import { BoardError } from "@/lib/board";
import { fail, ok, readJson, requireEditor } from "@/lib/http";
import { isMatchBucket, viewForOrder } from "@/lib/matches";
import { getMatchesRepository } from "@/lib/matchesStore";
import { getRepository } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireEditor(request);
    const body = (await readJson(request)) as { orderId?: unknown; phone?: unknown; bucket?: unknown };
    if (typeof body.orderId !== "string" || !body.orderId.trim()) throw new BoardError("Choose an order.");
    if (typeof body.phone !== "string" || !body.phone.trim()) throw new BoardError("Choose a candidate.");
    if (!isMatchBucket(body.bucket)) throw new BoardError("Choose Interested, Not interested, No reply yet, or Needs a look.");
    const board = await getRepository().read();
    const order = board.orders.find((item) => item.id === body.orderId);
    if (!order) throw new BoardError("That order is not on the board.", 404);
    const list = await getMatchesRepository().moveBucket(body.orderId, body.phone, body.bucket);
    return ok({ list: viewForOrder(list, order) });
  } catch (error) {
    return fail(error);
  }
}
