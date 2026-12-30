import { priorForPerson } from "@/lib/iecPrior";
import { getIecRepository } from "@/lib/iecStore";
import { fail, ok } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const search = new URL(request.url).searchParams;
    const state = await getIecRepository().read();
    const prior = priorForPerson(state.candidates, {
      phone: search.get("phone") ?? "",
      firstName: search.get("firstName") ?? "",
      lastName: search.get("lastName") ?? "",
      excludeId: search.get("excludeId") ?? undefined,
    });
    return ok({ prior });
  } catch (error) {
    return fail(error);
  }
}
