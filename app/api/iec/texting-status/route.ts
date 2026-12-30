import { textingMode } from "@/lib/iecTexting";
import { fail, ok } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const mode = textingMode();
    const testPhone = process.env.TEST_PHONE?.trim() || process.env.IEC_TEST_PHONE?.trim() || "";
    return ok({
      mode,
      testPhone: mode === "test" ? testPhone : "",
      channelConfigured: Boolean(process.env.WHIPPY_CHANNEL_ID?.trim()),
      keyConfigured: Boolean(process.env.WHIPPY_API_KEY?.trim()),
      iecTextingEnabled: process.env.IEC_TEXTING_ENABLED?.trim().toLowerCase() === "true",
    });
  } catch (error) {
    return fail(error);
  }
}
