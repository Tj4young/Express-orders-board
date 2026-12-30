"use client";

import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { useBoard } from "./BoardProvider";
import "./team-assistant.css";

const STORAGE_KEY = "express-team-assistant";
const PASSCODE_KEY = "express-orders-passcode";

const SUGGESTIONS = [
  "What orders are open in Mesa?",
  "Who filled the most this month?",
  "Who's confirmed for Thursday's IEC interview?",
  "Send a text to all IEC pipeline candidates",
];

type Confirmation = {
  token: string;
  title: string;
  summary: string;
  details: string[];
};

type ChatItem =
  | { id: string; kind: "user" | "assistant"; text: string }
  | { id: string; kind: "confirmation"; confirmation: Confirmation; status: "pending" | "confirmed" | "cancelled" };

type StoredChat = {
  items: ChatItem[];
};

function newId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function loadStored(): ChatItem[] {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredChat;
    return Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

export function TeamAssistant() {
  const pathname = usePathname();
  const { unlocked, openUnlock } = useBoard();
  const [fullscreen, setFullscreen] = useState(false);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ChatItem[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [configured, setConfigured] = useState(true);
  const [demo, setDemo] = useState(false);
  const [priorAck, setPriorAck] = useState<Record<string, boolean>>({});
  const logRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const primed = useRef(false);

  const hideForBattleTv = pathname === "/battle" && fullscreen;

  useEffect(() => {
    const sync = () => setFullscreen(Boolean(document.fullscreenElement));
    sync();
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  useEffect(() => {
    if (primed.current) return;
    primed.current = true;
    setItems(loadStored());
    void fetch("/api/assistant", { cache: "no-store" })
      .then((response) => response.json())
      .then((body: { configured?: boolean; demo?: boolean }) => {
        setConfigured(body.configured !== false);
        setDemo(Boolean(body.demo));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!primed.current) return;
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ items } satisfies StoredChat));
  }, [items]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [items, status, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const history = useMemo(() => {
    return items.flatMap((item) => {
      if (item.kind === "user" || item.kind === "assistant") {
        return [{ role: item.kind, content: item.text }];
      }
      return [];
    });
  }, [items]);

  if (hideForBattleTv) return null;

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    setBusy(true);
    setError("");
    setStatus("Thinking…");
    setDraft("");
    const userItem: ChatItem = { id: newId(), kind: "user", text: question };
    const assistantId = newId();
    setItems((current) => [...current, userItem, { id: assistantId, kind: "assistant", text: "" }]);

    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: [...history, { role: "user", content: question }] }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "The assistant couldn't answer. Try again.");
      }
      if (!response.body) throw new Error("The assistant couldn't answer. Try again.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let answer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as {
            type: string;
            text?: string;
            error?: string;
            demo?: boolean;
            confirmation?: Confirmation;
          };
          if (event.type === "status" && event.text) setStatus(event.text);
          if (event.type === "delta" && event.text) {
            answer += event.text;
            const snapshot = answer;
            setItems((current) =>
              current.map((item) => (item.id === assistantId ? { ...item, kind: "assistant", text: snapshot } : item)),
            );
          }
          if (event.type === "confirmation" && event.confirmation) {
            const confirmation = event.confirmation;
            setItems((current) => [
              ...current,
              { id: newId(), kind: "confirmation", confirmation, status: "pending" },
            ]);
          }
          if (event.type === "error" && event.error) throw new Error(event.error);
          if (event.type === "done" && event.demo) setDemo(true);
        }
      }
      if (!answer) {
        setItems((current) =>
          current.map((item) =>
            item.id === assistantId && item.kind === "assistant" && !item.text
              ? { ...item, text: "Done." }
              : item,
          ),
        );
      }
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "The assistant couldn't answer. Try again.";
      setError(message);
      setItems((current) =>
        current.map((item) =>
          item.id === assistantId && item.kind === "assistant" ? { ...item, text: message } : item,
        ),
      );
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  async function attachFile(file: File) {
    if (busy) return;
    setBusy(true);
    setError("");
    setStatus("Reading the spreadsheet…");
    setItems((current) => [...current, { id: newId(), kind: "user", text: `Attached ${file.name}` }]);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch("/api/assistant/attach", { method: "POST", body });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; confirmation?: Confirmation };
      if (!response.ok || !payload.confirmation) throw new Error(payload.error || "That spreadsheet didn't parse.");
      const confirmation = payload.confirmation;
      setItems((current) => [
        ...current,
        { id: newId(), kind: "confirmation", confirmation, status: "pending" },
        {
          id: newId(),
          kind: "assistant",
          text: "Review the preview card. Nothing is added until you tap Confirm. Import never sends a text.",
        },
      ]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That spreadsheet didn't parse.");
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  async function decide(
    itemId: string,
    confirmation: Confirmation,
    decision: "confirm" | "cancel",
    acknowledgePriorSubmit = false,
  ) {
    if (decision === "confirm" && !unlocked) {
      openUnlock();
      setError("Unlock with the team passcode, then tap Confirm.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const headers = new Headers({ "Content-Type": "application/json" });
      const passcode = window.localStorage.getItem(PASSCODE_KEY) ?? "";
      if (passcode) headers.set("x-team-passcode", passcode);
      const response = await fetch("/api/assistant/confirm", {
        method: "POST",
        headers,
        body: JSON.stringify({ token: confirmation.token, decision, acknowledgePriorSubmit }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.status === 401) {
        openUnlock();
        throw new Error("Unlock with the team passcode, then tap Confirm.");
      }
      if (!response.ok) throw new Error(body.error || "That change didn't save.");
      setItems((current) =>
        current.map((item) =>
          item.id === itemId && item.kind === "confirmation"
            ? { ...item, status: decision === "confirm" ? "confirmed" : "cancelled" }
            : item,
        ),
      );
      setItems((current) => [
        ...current,
        {
          id: newId(),
          kind: "assistant",
          text: decision === "confirm" ? `Saved: ${confirmation.summary}` : "Cancelled. Nothing was changed.",
        },
      ]);
      if (decision === "confirm") window.dispatchEvent(new Event("express-board-changed"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That change didn't save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        className="assistant-fab"
        type="button"
        aria-label="Open team assistant"
        data-testid="assistant-open"
        onClick={() => setOpen(true)}
      >
        <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6A2.5 2.5 0 0 1 16.5 15H12l-4 4v-4H7.5A2.5 2.5 0 0 1 5 12.5z" />
        </svg>
      </button>
      {open && (
        <>
          <button className="assistant-backdrop" type="button" aria-label="Close team assistant" onClick={() => setOpen(false)} />
          <aside className="assistant-drawer" role="dialog" aria-modal="true" aria-labelledby="assistant-title">
            <div className="assistant-head">
              <div>
                <p className="assistant-kicker">Tempe · Mesa</p>
                <h2 id="assistant-title">Team assistant</h2>
              </div>
              <button className="btn btn-on-blue" type="button" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
            <div className="assistant-log" ref={logRef}>
              {demo && <p className="assistant-demo">Demo mode: sample assistant, not a live model.</p>}
              {!configured && (
                <p className="assistant-error">Assistant not configured yet. Ask Tim to add the assistant API key in Vercel, then redeploy.</p>
              )}
              {items.length === 0 && configured && (
                <>
                  <p className="assistant-empty">Ask about open orders, fills, wins, lost jobs, or IEC interviews.</p>
                  <div className="assistant-prompts">
                    {SUGGESTIONS.map((prompt) => (
                      <button key={prompt} type="button" onClick={() => void send(prompt)}>
                        {prompt}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {items.map((item) => {
                if (item.kind === "confirmation") {
                  return (
                    <div className="assistant-card" key={item.id} data-testid="assistant-confirm-card">
                      <h3>{item.confirmation.title}</h3>
                      <p>{item.confirmation.summary}</p>
                      <ul>
                        {item.confirmation.details.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                      {item.status === "pending" ? (
                        <>
                          {!unlocked && <p className="assistant-lock">Unlock with the team passcode before confirming.</p>}
                          {item.confirmation.details.some((line) => line.startsWith("previously submitted:") && !line.endsWith(": 0")) && (
                            <label className="assistant-lock">
                              <input
                                type="checkbox"
                                data-testid="assistant-prior-ack"
                                checked={priorAck[item.id] === true}
                                onChange={(event) =>
                                  setPriorAck((current) => ({ ...current, [item.id]: event.target.checked }))
                                }
                              />{" "}
                              Submit anyway
                            </label>
                          )}
                          <div className="assistant-card-actions">
                            <button
                              className="btn btn-primary"
                              type="button"
                              data-testid="assistant-confirm"
                              disabled={
                                busy ||
                                (item.confirmation.details.some(
                                  (line) => line.startsWith("previously submitted:") && !line.endsWith(": 0"),
                                ) &&
                                  priorAck[item.id] !== true)
                              }
                              onClick={() => void decide(item.id, item.confirmation, "confirm", priorAck[item.id] === true)}
                            >
                              Confirm
                            </button>
                            <button
                              className="btn btn-ghost"
                              type="button"
                              disabled={busy}
                              onClick={() => void decide(item.id, item.confirmation, "cancel")}
                            >
                              Cancel
                            </button>
                          </div>
                        </>
                      ) : (
                        <p>{item.status === "confirmed" ? "Confirmed." : "Cancelled."}</p>
                      )}
                    </div>
                  );
                }
                return (
                  <div className={`assistant-msg ${item.kind}`} key={item.id}>
                    {item.text}
                  </div>
                );
              })}
              {status && <p className="assistant-status">{status}</p>}
              {error && <p className="assistant-error">{error}</p>}
            </div>
            <form
              className="assistant-compose"
              onSubmit={(event) => {
                event.preventDefault();
                void send(draft);
              }}
            >
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                hidden
                data-testid="assistant-attach-input"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void attachFile(file);
                }}
              />
              <button
                className="btn btn-ghost"
                type="button"
                data-testid="assistant-attach"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
              >
                Attach
              </button>
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Ask the team assistant"
                aria-label="Ask the team assistant"
                rows={2}
              />
              <button className="btn btn-primary" type="submit" disabled={busy || !draft.trim()}>
                Send
              </button>
            </form>
          </aside>
        </>
      )}
    </>
  );
}
