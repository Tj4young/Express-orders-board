import { BoardError } from "../board";
import { readAssistantConfig, NOT_CONFIGURED_MESSAGE } from "./config";
import { signPendingWrite } from "./confirm";
import { createDemoClient } from "./demo";
import { buildSystemPrompt } from "./prompt";
import { createProviderClient, type LlmClient } from "./provider";
import {
  assistantTools,
  createRuntime,
  isWriteTool,
  MAX_TOOL_LOOPS,
  proposeWrite,
  runReadTool,
  toolStatusLabel,
  type AssistantRuntime,
} from "./tools";
import type { ChatMessage, LlmMessage, StreamEvent } from "./types";

export const MAX_CHAT_MESSAGES = 16;
export const MAX_MESSAGE_CHARS = 2000;
export const MAX_CONVERSATION_CHARS = 12000;

export function sanitizeChatMessages(input: unknown): ChatMessage[] {
  if (!Array.isArray(input)) throw new BoardError("Send the conversation as a list of messages.");
  const messages: ChatMessage[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    const role = (item as { role?: unknown }).role;
    const content = (item as { content?: unknown }).content;
    if (role !== "user" && role !== "assistant") continue;
    if (typeof content !== "string") continue;
    const trimmed = content.trim();
    if (!trimmed) continue;
    if (trimmed.length > MAX_MESSAGE_CHARS) {
      throw new BoardError("That message is too long. Shorten it and try again.");
    }
    messages.push({ role, content: trimmed });
  }
  if (messages.length === 0) throw new BoardError("Ask a question first.");
  const clipped = messages.slice(-MAX_CHAT_MESSAGES);
  const total = clipped.reduce((sum, message) => sum + message.content.length, 0);
  if (total > MAX_CONVERSATION_CHARS) {
    throw new BoardError("This chat is too long. Clear it and start a shorter question.");
  }
  if (clipped[clipped.length - 1]?.role !== "user") {
    throw new BoardError("Ask a question first.");
  }
  return clipped;
}

function clientForConfig(): { client: LlmClient; demo: boolean } {
  const config = readAssistantConfig();
  if (!config) throw new BoardError(NOT_CONFIGURED_MESSAGE, 503);
  if (config.demo) return { client: createDemoClient(), demo: true };
  return { client: createProviderClient(config), demo: false };
}

export async function runAssistantTurn(options: {
  messages: ChatMessage[];
  runtime?: AssistantRuntime;
  client?: LlmClient;
  demo?: boolean;
  emit: (event: StreamEvent) => void;
}): Promise<void> {
  const runtime = options.runtime ?? (await createRuntime());
  const using = options.client
    ? { client: options.client, demo: Boolean(options.demo) }
    : clientForConfig();
  const tools = assistantTools(Boolean(runtime.iec));
  const history: LlmMessage[] = [
    { role: "system", content: buildSystemPrompt(runtime.now, Boolean(runtime.iec)) },
    ...options.messages.map((message) => ({ role: message.role, content: message.content })),
  ];

  for (let loop = 0; loop < MAX_TOOL_LOOPS; loop += 1) {
    const turn = await using.client.complete({
      messages: history,
      tools,
      onDelta: (text) => {
        options.emit({ type: "delta", text });
      },
    });

    if (turn.toolCalls.length === 0) {
      options.emit({ type: "done", demo: using.demo });
      return;
    }

    history.push({
      role: "assistant",
      content: turn.content,
      toolCalls: turn.toolCalls,
    });

    let pendingConfirmation = false;
    for (const call of turn.toolCalls) {
      options.emit({ type: "status", text: toolStatusLabel(call.name) });
      try {
        if (isWriteTool(call.name)) {
          const pending = await proposeWrite(runtime, call.name, call.arguments);
          const token = signPendingWrite(pending);
          options.emit({
            type: "confirmation",
            confirmation: {
              token,
              title: pending.title,
              summary: pending.summary,
              details: pending.details,
            },
          });
          history.push({
            role: "tool",
            toolCallId: call.id,
            name: call.name,
            content: JSON.stringify({
              status: "waiting_for_confirmation",
              summary: pending.summary,
              note: "Do not claim this change was saved. Staff must tap Confirm.",
            }),
          });
          pendingConfirmation = true;
        } else {
          const result = await runReadTool(runtime, call.name, call.arguments);
          history.push({
            role: "tool",
            toolCallId: call.id,
            name: call.name,
            content: JSON.stringify(result),
          });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "That lookup failed.";
        history.push({
          role: "tool",
          toolCallId: call.id,
          name: call.name,
          content: JSON.stringify({ error: message }),
        });
      }
    }

    if (pendingConfirmation) {
      const follow = await using.client.complete({
        messages: history,
        tools,
        onDelta: (text) => options.emit({ type: "delta", text }),
      });
      if (follow.content && follow.toolCalls.length === 0) {
        options.emit({ type: "done", demo: using.demo });
        return;
      }
      options.emit({
        type: "delta",
        text: "Review the confirmation card. Nothing is saved until you tap Confirm.",
      });
      options.emit({ type: "done", demo: using.demo });
      return;
    }
  }

  options.emit({
    type: "delta",
    text: "I hit the lookup limit for this question. Ask a narrower question.",
  });
  options.emit({ type: "done", demo: using.demo });
}
