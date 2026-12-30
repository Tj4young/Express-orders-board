import { createWhippyClient } from "@/lib/whippy";
import { fail, ok, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireEditor(request);
    const channels = await createWhippyClient().listChannels();
    return ok({ channels });
  } catch (error) {
    return fail(error);
  }
}
