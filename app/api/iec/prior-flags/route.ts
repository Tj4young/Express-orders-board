import { priorFlagsForPhones } from "@/lib/iecPrior";
import { getIecRepository } from "@/lib/iecStore";
import { fail, ok, readJson } from "@/lib/http";

export const dynamic = "force-dynamic";

function phonesFrom(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 500);
}

export async function POST(request: Request) {
  try {
    const body = (await readJson(request)) as { phones?: unknown };
    const phones = phonesFrom(body.phones);
    const index = await getIecRepository().readPriorIndex();
    return ok({ priors: priorFlagsForPhones(index.entries, phones) });
  } catch (error) {
    return fail(error);
  }
}

export async function GET(request: Request) {
  try {
    const search = new URL(request.url).searchParams;
    const phones = (search.get("phones") ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 500);
    const index = await getIecRepository().readPriorIndex();
    return ok({ priors: priorFlagsForPhones(index.entries, phones) });
  } catch (error) {
    return fail(error);
  }
}
