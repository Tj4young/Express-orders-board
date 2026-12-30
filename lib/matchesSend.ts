import "server-only";

import { BoardError } from "./board";
import { formatUsPhone } from "./iec";
import { inQuietHours } from "./iecTexting";
import {
  assertMatchSegment,
  defaultMatchMessage,
  findPersonByPhone,
  isDoNotText,
  recentlyTextedForOrder,
  type MatchPerson,
} from "./matches";
import { getMatchesRepository } from "./matchesStore";
import { requireOfficeWhippy } from "./officeWhippy";
import { isOpenOrder } from "./status";
import { getRepository } from "./store";
import { sharedTestPhone, sharedTextingMode } from "./textingMode";
import type { Order } from "./types";
import { createWhippyClient, resolveWhippyFromPhone } from "./whippy";

export type MatchSendResult = {
  phone: string;
  name: string;
  status: "sent" | "skipped";
  reason?: string;
};

function personName(person: MatchPerson): string {
  return `${person.firstName} ${person.lastName}`.trim() || formatUsPhone(person.phone);
}

export function renderMatchMessage(order: Order, person: MatchPerson, template: string): string {
  const city = order.office === "tempe" ? "Tempe" : "Mesa";
  const greeting = person.firstName.trim() ? `Hi ${person.firstName.trim()}` : "Hi there";
  let rendered = template.trim();
  if (!rendered) {
    rendered = defaultMatchMessage({
      firstName: person.firstName,
      position: order.position,
      city,
      pay: order.payRate,
    });
  } else {
    rendered = rendered
      .replaceAll("{Hi first|Hi there}", greeting)
      .replaceAll("{first}", person.firstName.trim() || "there")
      .replaceAll("{position}", order.position)
      .replaceAll("{city}", city)
      .replaceAll("{pay}", order.payRate);
  }
  return assertMatchSegment(rendered);
}

export async function sendMatchTexts(input: {
  orderId: string;
  phones: string[];
  body: string;
  resend?: boolean;
  now?: Date;
}): Promise<{ results: MatchSendResult[]; sent: number }> {
  const mode = sharedTextingMode();
  if (mode === "off") throw new BoardError("Texting is off. Set TEXTING_MODE=live, or IEC_TEXTING_ENABLED=true.", 409);
  if (mode === "test" && !sharedTestPhone()) {
    throw new BoardError("Test texting needs TEST_PHONE or IEC_TEST_PHONE.", 409);
  }
  const now = input.now ?? new Date();
  if (inQuietHours(now)) {
    throw new BoardError("Match texts go out from 8 AM to 9 PM Arizona time.", 409);
  }

  const board = await getRepository().read();
  const order = board.orders.find((item) => item.id === input.orderId);
  if (!order) throw new BoardError("That order is not on the board.", 404);
  if (!isOpenOrder(order)) throw new BoardError("That order is filled or closed.", 409);

  const repo = getMatchesRepository();
  const whippy = requireOfficeWhippy(order.office);
  const client = createWhippyClient(whippy.apiKey);
  const from = await resolveWhippyFromPhone(client, whippy.channelId);
  const testPhone = mode === "test" ? sharedTestPhone() : "";

  const results: MatchSendResult[] = [];
  let sent = 0;
  for (const phone of input.phones) {
    const state = await repo.read();
    const list = state.lists[input.orderId];
    if (!list) throw new BoardError("That order has no match list.", 404);
    const person = findPersonByPhone(list, phone);
    if (!person) {
      results.push({ phone, name: phone, status: "skipped", reason: "Not on this list." });
      continue;
    }
    const name = personName(person);
    if (isDoNotText(state, person.phone)) {
      results.push({ phone: person.phone, name, status: "skipped", reason: "Do not text." });
      continue;
    }
    if (!input.resend && recentlyTextedForOrder(person, now)) {
      results.push({ phone: person.phone, name, status: "skipped", reason: "Already texted in the last 24 hours." });
      continue;
    }
    const body = renderMatchMessage(order, person, input.body);
    await client.sendSms({ from, to: testPhone || person.phone, body });
    await repo.recordSend(input.orderId, person.phone, body, now);
    sent += 1;
    results.push({ phone: person.phone, name, status: "sent" });
  }
  return { results, sent };
}
