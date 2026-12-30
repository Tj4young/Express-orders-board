import { fail, ok, requireEditor } from "@/lib/http";
import { attachZipViews, filterZipApplicants, parseOfficeId, zipPostings } from "@/lib/zipApplicants";
import { phonesForOffice } from "@/lib/zipPipeline";
import { getZipRepository } from "@/lib/zipStore";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireEditor(request);
    const url = new URL(request.url);
    const office = parseOfficeId(url.searchParams.get("office"));
    const state = await getZipRepository(office).read();
    const phones = await phonesForOffice(office);
    const filtered = filterZipApplicants(state.applicants, {
      posting: url.searchParams.get("posting") ?? "",
      from: url.searchParams.get("from") ?? "",
      to: url.searchParams.get("to") ?? "",
      query: url.searchParams.get("q") ?? "",
    });
    return ok({
      office,
      applicants: attachZipViews(filtered, phones.pipeline, phones.interviews),
      postings: zipPostings(state.applicants),
      total: state.applicants.length,
      updatedAt: state.updatedAt,
    });
  } catch (error) {
    return fail(error);
  }
}
