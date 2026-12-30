import { BoardError } from "../board";
import type { AssistantConfig, LlmMessage, LlmToolCall, LlmTurn, ToolDefinition } from "./types";

export type LlmClient = {
  complete: (input: {
    messages: LlmMessage[];
    tools: ToolDefinition[];
    onDelta?: (text: string) => void;
    maxTokens?: number;
  }) => Promise<LlmTurn>;
};

type OpenAiToolCallDelta = {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
};

function toOpenAiMessages(messages: LlmMessage[]) {
  return messages.map((message) => {
    if (message.role === "tool") {
      return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
    }
    if (message.role === "assistant" && message.toolCalls?.length) {
      return {
        role: "assistant",
        content: message.content || null,
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: call.arguments },
        })),
      };
    }
    return { role: message.role, content: message.content };
  });
}

function parseToolCalls(raw: unknown): LlmToolCall[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const row = item as { id?: unknown; function?: { name?: unknown; arguments?: unknown } };
    const name = typeof row.function?.name === "string" ? row.function.name : "";
    if (!name) return [];
    return [
      {
        id: typeof row.id === "string" && row.id ? row.id : `call_${index}`,
        name,
        arguments: typeof row.function?.arguments === "string" ? row.function.arguments : "{}",
      },
    ];
  });
}

async function readError(response: Response): Promise<never> {
  throw new BoardError("The assistant couldn't reach the model. Try again in a moment.", response.status >= 500 ? 503 : 502);
}

export function createProviderClient(config: AssistantConfig): LlmClient {
  return {
    async complete({ messages, tools, onDelta, maxTokens }) {
      let response: Response;
      try {
        response = await fetch(`${config.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: config.model,
            messages: toOpenAiMessages(messages),
            ...(tools.length > 0 ? { tools, tool_choice: "auto" } : {}),
            temperature: 0.2,
            max_tokens: maxTokens ?? 800,
            stream: Boolean(onDelta),
          }),
          cache: "no-store",
          signal: AbortSignal.timeout(45000),
        });
      } catch {
        throw new BoardError("The assistant couldn't reach the model. Try again in a moment.", 503);
      }

      if (!response.ok) await readError(response);

      if (!onDelta || !response.body) {
        const payload = (await response.json()) as {
          choices?: Array<{ message?: { content?: unknown; tool_calls?: unknown } }>;
        };
        const message = payload.choices?.[0]?.message;
        return {
          content: typeof message?.content === "string" ? message.content : "",
          toolCalls: parseToolCalls(message?.tool_calls),
        };
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let content = "";
      const toolAcc = new Map<number, LlmToolCall>();

      const consume = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) return;
        const data = trimmed.slice(5).trim();
        if (!data || data === "[DONE]") return;
        let payload: {
          choices?: Array<{
            delta?: { content?: unknown; tool_calls?: OpenAiToolCallDelta[] };
          }>;
        };
        try {
          payload = JSON.parse(data) as typeof payload;
        } catch {
          return;
        }
        const delta = payload.choices?.[0]?.delta;
        if (typeof delta?.content === "string" && delta.content) {
          content += delta.content;
          onDelta(delta.content);
        }
        for (const part of delta?.tool_calls ?? []) {
          const index = part.index ?? 0;
          const current = toolAcc.get(index) ?? { id: "", name: "", arguments: "" };
          if (part.id) current.id = part.id;
          if (part.function?.name) current.name += part.function.name;
          if (part.function?.arguments) current.arguments += part.function.arguments;
          toolAcc.set(index, current);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) consume(line);
      }
      if (buffer) consume(buffer);

      const toolCalls = [...toolAcc.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([index, call]) => ({
          id: call.id || `call_${index}`,
          name: call.name,
          arguments: call.arguments || "{}",
        }))
        .filter((call) => call.name);

      return { content, toolCalls };
    },
  };
}
