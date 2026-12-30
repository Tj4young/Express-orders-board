import { fail, ok, requireEditor } from "@/lib/http";
import { officeBulkTextingStatus } from "@/lib/officeTexting";
import { parseOfficeId } from "@/lib/zipApplicants";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireEditor(request);
    const office = parseOfficeId(new URL(request.url).searchParams.get("office"));
    return ok(officeBulkTextingStatus(office));
  } catch (error) {
    return fail(error);
  }
}
