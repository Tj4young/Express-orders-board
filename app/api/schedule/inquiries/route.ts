import { openInquiries } from "@/lib/inquiries";
import { attachInquiryViews } from "@/lib/inquiryActions";
import { getInquiryRepository } from "@/lib/inquiryStore";
import { parseOfficeId } from "@/lib/schedule";
import { fail, ok, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireEditor(request);
    const office = parseOfficeId(new URL(request.url).searchParams.get("office"));
    const state = await getInquiryRepository(office).read();
    const inquiries = openInquiries(state);
    return ok({
      office,
      count: inquiries.length,
      inquiries: await attachInquiryViews(office, inquiries),
      updatedAt: state.updatedAt,
    });
  } catch (error) {
    return fail(error);
  }
}
