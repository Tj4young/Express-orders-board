import { fail, ok } from "@/lib/http";
import { getMatchesRepository } from "@/lib/matchesStore";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return ok({ counts: await getMatchesRepository().counts() });
  } catch (error) {
    return fail(error);
  }
}
