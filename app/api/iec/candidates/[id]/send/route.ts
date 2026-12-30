import { BoardError } from "@/lib/board";
import { IEC_MESSAGE_KEYS } from "@/lib/iec";
import { sendCandidateMessage } from "@/lib/iecSend";
import { getIecRepository } from "@/lib/iecStore";
import type { IecMessageKey } from "@/lib/iecTypes";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  try {
    requireEditor(request);
    const { id } = await context.params;
    const body = (await readJson(request)) as { message?: unknown; resend?: unknown };
    if (typeof body.message !== "string" || !IEC_MESSAGE_KEYS.includes(body.message as IecMessageKey)) {
      throw new BoardError("Choose which text to send.");
    }
    const candidate = (await getIecRepository().read()).candidates.find((item) => item.id === id);
    if (!candidate) throw new BoardError("That candidate is not on the IEC list.", 404);
    const saved = await sendCandidateMessage(candidate, body.message as IecMessageKey, {
      resend: body.resend === true,
      ignoreQuietHours: true,
      automated: false,
    });
    return ok({ candidate: saved });
  } catch (error) {
    return fail(error);
  }
}
