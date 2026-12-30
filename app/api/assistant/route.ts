import { BoardError } from "@/lib/board";
import { fail } from "@/lib/http";
import { runAssistantTurn, sanitizeChatMessages } from "@/lib/assistant/chat";
import { assistantIsConfigured, NOT_CONFIGURED_MESSAGE, readAssistantConfig } from "@/lib/assistant/config";
import { loadIecAdapter } from "@/lib/assistant/iec";
import { assertAssistantRateLimit, clientIp } from "@/lib/assistant/rate-limit";
import type { StreamEvent } from "@/lib/assistant/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const iec = await loadIecAdapter();
  const config = readAssistantConfig();
  return Response.json(
    {
      configured: assistantIsConfigured(),
      demo: Boolean(config?.demo),
      iecAvailable: Boolean(iec),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  try {
    await assertAssistantRateLimit(clientIp(request));
    if (!assistantIsConfigured()) {
      throw new BoardError(NOT_CONFIGURED_MESSAGE, 503);
    }
    const body = (await request.json().catch(() => null)) as { messages?: unknown } | null;
    const messages = sanitizeChatMessages(body?.messages);

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const emit = (event: StreamEvent) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };
        try {
          await runAssistantTurn({ messages, emit });
        } catch (error) {
          const message =
            error instanceof BoardError ? error.message : "The assistant couldn't answer. Try again.";
          emit({ type: "error", error: message });
          emit({ type: "done" });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return fail(error);
  }
}
