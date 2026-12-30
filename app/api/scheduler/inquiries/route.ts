import { openInquiries, parseInquiryInput } from "@/lib/inquiries";
import { attachInquiryViews } from "@/lib/inquiryActions";
import { getInquiryRepository } from "@/lib/inquiryStore";
import { parseOfficeId } from "@/lib/schedule";
import { requireSchedulerOrPasscode, requireSchedulerToken } from "@/lib/scheduleAuth";
import { fail, ok, readJson } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireSchedulerOrPasscode(request);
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

export async function POST(request: Request) {
  try {
    requireSchedulerToken(request);
    const body = await readJson(request);
    const input = parseInquiryInput(body);
    const result = await getInquiryRepository(input.office).upsert(input);
    return ok(
      {
        inquiry: result.inquiry,
        created: result.created,
      },
      result.created ? 201 : 200,
    );
  } catch (error) {
    return fail(error);
  }
}
