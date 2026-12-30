import { fail, ok } from "@/lib/http";
import { readRecordVersions } from "@/lib/versions";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return ok(await readRecordVersions());
  } catch (error) {
    return fail(error);
  }
}
