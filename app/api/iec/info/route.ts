import { readIecInfo, writeIecInfo } from "@/lib/iecInfoStore";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return ok({ info: await readIecInfo() });
  } catch (error) {
    return fail(error);
  }
}

export async function PATCH(request: Request) {
  try {
    requireEditor(request);
    return ok({ info: await writeIecInfo(await readJson(request)) });
  } catch (error) {
    return fail(error);
  }
}
