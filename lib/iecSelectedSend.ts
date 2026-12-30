import "server-only";

import { BoardError } from "./board";
import { candidateName } from "./iec";
import { getIecRepository } from "./iecStore";
import { assertSelectedText, iecSelectedTextingOn, renderSelectedText } from "./iecSelectedText";
import { destinationPhone, inQuietHours, textingMode } from "./iecTexting";
import { createWhippyClient, resolveWhippyFromPhone } from "./whippy";

export type SelectedTextResult = {
  sent: number;
  skipped: number;
  failed: number;
  recipients: Array<{ id: string; status: string; reason: string }>;
};

export async function sendSelectedIecTexts(options: {
  ids: string[];
  message: string;
  now?: Date;
}): Promise<SelectedTextResult> {
  if (!iecSelectedTextingOn()) {
    throw new BoardError("IEC texting is off", 409);
  }
  const now = options.now ?? new Date();
  if (inQuietHours(now)) {
    throw new BoardError("IEC texts go out from 8 AM to 9 PM Arizona time.", 409);
  }
  let template = "";
  try {
    template = assertSelectedText(options.message);
  } catch (error) {
    throw new BoardError(error instanceof Error ? error.message : "Write the text first.");
  }
  const ids = [...new Set(options.ids.filter((id) => typeof id === "string" && id.trim()))];
  if (ids.length === 0) throw new BoardError("Select at least one person.");

  const state = await getIecRepository().read();
  const people = ids
    .map((id) => state.candidates.find((candidate) => candidate.id === id))
    .filter((candidate): candidate is NonNullable<typeof candidate> => Boolean(candidate));
  if (people.length === 0) throw new BoardError("Those people are not on the IEC list.", 404);

  const client = createWhippyClient();
  const from = await resolveWhippyFromPhone(client);
  const recipients: SelectedTextResult["recipients"] = [];
  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const person of people) {
    if (person.doNotText) {
      skipped += 1;
      recipients.push({ id: person.id, status: "skipped", reason: "do-not-text" });
      continue;
    }
    const body = renderSelectedText(template, person.firstName);
    try {
      try {
        assertSelectedText(body);
      } catch (error) {
        throw new BoardError(error instanceof Error ? error.message : "That text cannot be sent.");
      }
      const dest = destinationPhone(person.phone, candidateName(person));
      const payload = `${dest.prefix}${body}`;
      await client.sendSms({ from, to: dest.to, body: payload });
      sent += 1;
      recipients.push({ id: person.id, status: "sent", reason: textingMode() });
    } catch (error) {
      failed += 1;
      recipients.push({
        id: person.id,
        status: "failed",
        reason: error instanceof Error ? error.message : "The text didn't send.",
      });
    }
  }

  return { sent, skipped, failed, recipients };
}
