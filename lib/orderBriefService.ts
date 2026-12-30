import "server-only";

import { BoardError } from "./board";
import { generateOrderBrief } from "./orderBriefGenerate";
import { parseOfficeParam, type OrderBriefView } from "./orderBrief";
import { readCachedBrief, withBriefLock, writeCachedBrief } from "./orderBriefStore";
import { getRepository } from "./store";
import type { Order } from "./types";

async function loadOfficeOrder(orderId: string, officeParam: string | null): Promise<Order> {
  const office = parseOfficeParam(officeParam);
  const board = await getRepository().read();
  const order = board.orders.find((item) => item.id === orderId);
  if (!order) throw new BoardError("That order is not on the board.", 404);
  if (order.office !== office) {
    throw new BoardError("That order belongs to the other office.", 404);
  }
  return order;
}

export async function getOrderBrief(orderId: string, officeParam: string | null, refresh: boolean): Promise<OrderBriefView> {
  const order = await loadOfficeOrder(orderId, officeParam);
  if (!refresh) {
    const cached = await readCachedBrief(order);
    if (cached) return { ...cached, cached: true };
  }

  return withBriefLock(order, async () => {
    if (!refresh) {
      const cached = await readCachedBrief(order);
      if (cached) return { ...cached, cached: true };
    }
    const brief = await generateOrderBrief(order);
    await writeCachedBrief(order, brief);
    return { ...brief, cached: false };
  });
}
