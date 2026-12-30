"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { formatTextedBadge } from "@/lib/bulkText";
import { formatUsPhone } from "@/lib/iec";
import type { PriorSummary } from "@/lib/iecPrior";
import { IecPriorBadge } from "./IecPriorFlag";
import { BulkTextBar } from "./BulkTextBar";
import { BulkTextDialog } from "./BulkTextDialog";
import { PersonSelect, SelectAllHeader } from "./PersonSelect";
import { useOfficeTextingReady } from "./useOfficeTextingReady";
import { usePersonSelection } from "./usePersonSelection";
import { useVersionedPoll } from "./useVersionedPoll";
import "./bulk-text.css";
import "./iec-interviews.css";
import {
  MATCH_BUCKET_LABELS,
  MATCH_BUCKETS,
  MATCH_SMS_LIMIT,
  defaultMatchMessage,
  matchSegmentLength,
  type MatchBucket,
  type MatchListView,
  type MatchPerson,
} from "@/lib/matches";
import { OFFICES } from "@/lib/offices";
import type { OfficeId, Order } from "@/lib/types";

const PASSCODE_KEY = "express-orders-passcode";

type Props = {
  order: Order;
  office: OfficeId;
  open: boolean;
  onClose: () => void;
};

function passcode(): string {
  return window.localStorage.getItem(PASSCODE_KEY) ?? "";
}

function ago(iso: string, now: number): string {
  const delta = Math.max(0, now - Date.parse(iso));
  const minutes = Math.round(delta / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hr ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function prettyTime(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Phoenix",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function MatchesPanel({ order, office, open, onClose }: Props) {
  const [list, setList] = useState<MatchListView | null>(null);
  const [tab, setTab] = useState<MatchBucket>("no_reply");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const [draft, setDraft] = useState("");
  const [priors, setPriors] = useState<Record<string, PriorSummary | null>>({});
  const [confirm, setConfirm] = useState<{ phones: string[]; resend: boolean; title: string } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [composeOpen, setComposeOpen] = useState(false);

  const load = useCallback(async () => {
    if (order.office !== office) throw new Error("That match list belongs to the other office.");
    const response = await fetch(`/api/matches?orderId=${encodeURIComponent(order.id)}`, {
      headers: { "x-team-passcode": passcode() },
      cache: "no-store",
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string; list?: MatchListView | null };
    if (!response.ok) throw new Error(body.error || "The match list didn't load.");
    if (body.list && body.list.office !== office) throw new Error("That match list belongs to the other office.");
    setList(body.list ?? null);
    if (body.list) {
      const city = office === "tempe" ? "Tempe" : "Mesa";
      setDraft((current) =>
        current
          ? current
          : defaultMatchMessage({
              firstName: "",
              position: order.position,
              city,
              pay: order.payRate,
            }).replace("Hi there", "{Hi first|Hi there}"),
      );
    }
  }, [office, order.id, order.office, order.payRate, order.position]);

  useEffect(() => {
    if (!open || office !== "mesa") {
      setPriors({});
      return;
    }
    const phones = (list?.candidates ?? []).map((person) => person.phone);
    if (phones.length === 0) {
      setPriors({});
      return;
    }
    void fetch("/api/iec/prior-flags", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phones }),
      cache: "no-store",
    })
      .then((response) => response.json())
      .then((body: { priors?: Record<string, PriorSummary | null> }) => {
        setPriors(body.priors ?? {});
      })
      .catch(() => setPriors({}));
  }, [open, office, list]);

  useEffect(() => {
    if (!open) return;
    if (order.office !== office) {
      onClose();
      return;
    }
    setError("");
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, load, onClose, office, order.office]);

  useVersionedPoll(
    async () => {
      setNow(Date.now());
      try {
        await load();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "The match list didn't load.");
      }
    },
    ["matches", "iec"],
    open && order.office === office,
  );

  const grouped = useMemo(() => {
    const buckets: Record<MatchBucket, MatchPerson[]> = {
      interested: [],
      not_interested: [],
      no_reply: [],
      needs_look: [],
    };
    for (const person of list?.candidates ?? []) buckets[person.bucket].push(person);
    return buckets;
  }, [list]);

  const rows = grouped[tab];
  const visibleIds = useMemo(() => rows.map((person) => person.phone), [rows]);
  const selection = usePersonSelection(visibleIds);
  const textingReady = useOfficeTextingReady(office, open);

  const preview = draft.replaceAll("{Hi first|Hi there}", "Hi there");
  const length = matchSegmentLength(preview);
  const tooLong = length == null || length > MATCH_SMS_LIMIT;

  async function copyPhone(phone: string) {
    try {
      await navigator.clipboard.writeText(formatUsPhone(phone));
      setCopied(phone);
      window.setTimeout(() => setCopied(""), 1500);
    } catch {
      setCopied("");
    }
  }

  async function move(person: MatchPerson, bucket: MatchBucket) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/matches/bucket", {
        method: "POST",
        headers: { "content-type": "application/json", "x-team-passcode": passcode() },
        body: JSON.stringify({ orderId: order.id, phone: person.phone, bucket }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string; list?: MatchListView };
      if (!response.ok) throw new Error(body.error || "That move didn't save.");
      if (body.list) setList(body.list);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That move didn't save.");
    } finally {
      setBusy(false);
    }
  }

  async function sendConfirmed() {
    if (!confirm) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/matches/text", {
        method: "POST",
        headers: { "content-type": "application/json", "x-team-passcode": passcode() },
        body: JSON.stringify({
          orderId: order.id,
          phones: confirm.phones,
          body: draft,
          resend: confirm.resend,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string; sent?: number };
      if (!response.ok) throw new Error(body.error || "The text didn't send.");
      setConfirm(null);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The text didn't send.");
    } finally {
      setBusy(false);
    }
  }

  if (!open || order.office !== office) return null;

  const noReplyPhones = grouped.no_reply.filter((person) => !person.textedAt).map((person) => person.phone);

  return (
    <>
      <button className="matches-backdrop" type="button" aria-label="Close matches" onClick={onClose} />
      <aside className="matches-drawer is-open" role="dialog" aria-modal="true" aria-label={`Matches for ${order.position}`} data-testid="matches-panel">
        <div className="matches-head">
          <div>
            <p className="eyebrow">{OFFICES[office].name} matches</p>
            <h2>
              {order.position} · {order.client}
            </h2>
            <p className="matches-meta">
              {list ? (
                <>
                  Source {list.source} · refreshed {ago(list.receivedAt, now)}
                </>
              ) : (
                "No list pushed for this order yet."
              )}
            </p>
          </div>
          <button className="btn btn-ghost" type="button" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="matches-tabs" role="tablist" aria-label="Match replies">
          {MATCH_BUCKETS.map((bucket) => (
            <button
              key={bucket}
              className={`matches-tab${tab === bucket ? " is-active" : ""}`}
              type="button"
              role="tab"
              aria-selected={tab === bucket}
              data-testid={`matches-tab-${bucket}`}
              onClick={() => setTab(bucket)}
            >
              {MATCH_BUCKET_LABELS[bucket]} ({grouped[bucket].length})
            </button>
          ))}
        </div>

        <div className="matches-compose">
          <label className="field wide">
            Text message
            <textarea
              rows={3}
              value={draft}
              data-testid="matches-message"
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <p className={`matches-count${tooLong ? " is-bad" : ""}`}>
            {length == null ? "Use plain letters, with no emoji." : `${length} / ${MATCH_SMS_LIMIT} GSM-7`}
          </p>
          <button
            className="btn btn-primary"
            type="button"
            data-testid="text-all-no-reply"
            disabled={busy || tooLong || noReplyPhones.length === 0}
            onClick={() => setConfirm({ phones: noReplyPhones, resend: false, title: "Text all no-reply" })}
          >
            Text all no-reply ({noReplyPhones.length})
          </button>
        </div>

        {error && <p className="form-error">{error}</p>}

        {rows.length > 0 && (
          <SelectAllHeader
            visibleIds={visibleIds}
            selectedIds={selection.selectedIds}
            onToggle={selection.toggleVisible}
          />
        )}

        <ul className="matches-list">
          {rows.length === 0 ? (
            <li className="matches-empty">Nobody in {MATCH_BUCKET_LABELS[tab].toLowerCase()}.</li>
          ) : (
            rows.map((person) => {
              const name = `${person.firstName} ${person.lastName}`.trim() || "Candidate";
              const recently = person.recentlyTexted || Boolean(person.textedAt);
              const textedAt = person.lastTextedAt || person.textedAt;
              return (
                <li key={person.phone} className="match-row" data-testid="match-row">
                  <div className="match-row-top">
                    <PersonSelect
                      id={person.phone}
                      name={name}
                      checked={selection.selectedIds.has(person.phone)}
                      onChange={(checked) => selection.toggle(person.phone, checked)}
                    />
                    <span className="match-rank">#{person.rank}</span>
                    <strong>{name}</strong>
                    {office === "mesa" && <IecPriorBadge prior={priors[person.phone]} />}
                    {person.tier && <span className="pill pill-tier">{person.tier}</span>}
                    {textedAt ? (
                      <span className="pill pill-texted" data-testid="texted-badge">
                        {formatTextedBadge(textedAt)}
                      </span>
                    ) : (
                      <span className="pill">Not texted</span>
                    )}
                  </div>
                  <button className="match-phone" type="button" onClick={() => void copyPhone(person.phone)}>
                    {copied === person.phone ? "Copied" : formatUsPhone(person.phone)}
                  </button>
                  {person.reason && <p className="match-reason">{person.reason}</p>}
                  {recently && (
                    <p className="match-flag">
                      Recently texted{person.lastTextedAt || person.textedAt ? ` · ${prettyTime(person.lastTextedAt || person.textedAt)}` : ""}
                    </p>
                  )}
                  {person.lastReplyText && (
                    <p className="match-reply">
                      Reply: {person.lastReplyText}
                      {person.lastReplyAt ? ` · ${prettyTime(person.lastReplyAt)}` : ""}
                    </p>
                  )}
                  <div className="match-actions">
                    <button
                      className="btn btn-primary"
                      type="button"
                      data-testid="match-text"
                      disabled={busy || tooLong}
                      onClick={() =>
                        setConfirm({
                          phones: [person.phone],
                          resend: Boolean(person.textedAt),
                          title: person.textedAt ? `Resend to ${name}` : `Text ${name}`,
                        })
                      }
                    >
                      {person.textedAt ? "Resend" : "Text"}
                    </button>
                    {tab === "needs_look" && (
                      <>
                        <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => void move(person, "interested")}>
                          Interested
                        </button>
                        <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => void move(person, "not_interested")}>
                          Not interested
                        </button>
                        <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => void move(person, "no_reply")}>
                          No reply yet
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })
          )}
        </ul>
        <BulkTextBar
          count={selection.selectedVisible.length}
          ready={textingReady}
          onText={() => setComposeOpen(true)}
          onClear={selection.clear}
        />
      </aside>
      {composeOpen && (
        <BulkTextDialog
          office={office}
          list="matches"
          ids={selection.selectedVisible}
          orderId={order.id}
          position={order.position}
          unlocked
          onNeedUnlock={() => undefined}
          onClose={() => setComposeOpen(false)}
          onSent={() => {
            void load();
          }}
        />
      )}

      {confirm && (
        <div className="backdrop matches-confirm-backdrop" onMouseDown={() => setConfirm(null)}>
          <div className="dialog" role="dialog" aria-modal="true" data-testid="matches-confirm" onMouseDown={(event) => event.stopPropagation()}>
            <p className="eyebrow">Confirm text</p>
            <h2>{confirm.title}</h2>
            <p className="hint">
              {confirm.phones.length} {confirm.phones.length === 1 ? "person" : "people"} · {office === "tempe" ? "Tempe" : "Mesa"} Whippy
              channel
            </p>
            <p className="matches-preview" data-testid="matches-preview">
              {preview}
            </p>
            <p className={`matches-count${tooLong ? " is-bad" : ""}`}>
              {length == null ? "Blocked: emoji or non GSM-7 characters." : `${length} / ${MATCH_SMS_LIMIT}`}
            </p>
            <div className="dialog-actions">
              <button className="btn btn-ghost" type="button" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button className="btn btn-primary" type="button" data-testid="matches-confirm-send" disabled={busy || tooLong} onClick={() => void sendConfirmed()}>
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
