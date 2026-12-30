"use client";

import { useCallback, useEffect, useState } from "react";

import { formatUsPhone } from "@/lib/iec";
import { personSubmitErrors, personSubmitReady } from "@/lib/personIdentity";
import type { PriorSummary } from "@/lib/iecPrior";
import type { PipelinePerson, PipelineTab } from "@/lib/iecPipelineTypes";

import { IecBulkTextDialog } from "./IecBulkTextDialog";
import { IecPriorBadge, IecPriorFlag } from "./IecPriorFlag";
import "./iec-pipeline.css";
import "./iec-interviews.css";

const PASSCODE_KEY = "express-orders-passcode";

const TABS: { id: PipelineTab; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "interested", label: "Interested" },
  { id: "not_interested", label: "Not interested" },
  { id: "no_reply", label: "No reply" },
];

async function pipelineFetch(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("Content-Type", "application/json");
  const passcode = typeof window === "undefined" ? "" : window.localStorage.getItem(PASSCODE_KEY) ?? "";
  if (passcode) headers.set("x-team-passcode", passcode);
  const response = await fetch(path, { ...init, headers, cache: "no-store" });
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    people?: Array<PipelinePerson & { prior?: PriorSummary | null }>;
    prior?: PriorSummary | null;
    counts?: Record<PipelineTab, number>;
    count?: number;
    skipped?: number;
    recipients?: Array<{ id: string; name: string; phone: string; skipReason: string | null }>;
  };
  if (!response.ok) throw new Error(body.error || "That didn't save. Try again.");
  return body;
}

export function IecPipelinePanel({
  unlocked,
  onUnlock,
  onMoveToInterview,
}: {
  unlocked: boolean;
  onUnlock: () => void;
  onMoveToInterview: (person: PipelinePerson) => void;
}) {
  const [tab, setTab] = useState<PipelineTab>("active");
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Array<PipelinePerson & { prior?: PriorSummary | null }>>([]);
  const [prior, setPrior] = useState<PriorSummary | null>(null);
  const [ackPrior, setAckPrior] = useState(false);
  const [counts, setCounts] = useState<Record<PipelineTab, number>>({
    active: 0,
    interested: 0,
    not_interested: 0,
    no_reply: 0,
  });
  const [error, setError] = useState("");
  const [texting, setTexting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ firstName: "", lastName: "", phone: "", email: "", positionInterest: "", notes: "" });
  const identity = personSubmitErrors(form.firstName, form.phone);
  const canSubmit = personSubmitReady(form.firstName, form.phone);

  useEffect(() => {
    if (!adding || !canSubmit) {
      setPrior(null);
      return;
    }
    const params = new URLSearchParams({
      firstName: form.firstName,
      lastName: form.lastName,
      phone: form.phone,
    });
    const timer = window.setTimeout(() => {
      void fetch(`/api/iec/prior?${params.toString()}`, { cache: "no-store" })
        .then((response) => response.json())
        .then((body: { prior?: PriorSummary | null }) => {
          setPrior(body.prior ?? null);
          setAckPrior(false);
        })
        .catch(() => setPrior(null));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [adding, canSubmit, form.firstName, form.lastName, form.phone]);

  const pull = useCallback(async () => {
    try {
      const body = await pipelineFetch(`/api/iec/pipeline?tab=${tab}&q=${encodeURIComponent(query)}`);
      setPeople(body.people ?? []);
      if (body.counts) setCounts(body.counts);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The pipeline didn't load.");
    }
  }, [tab, query]);

  useEffect(() => {
    void pull();
    const timer = window.setInterval(() => void pull(), 4000);
    return () => window.clearInterval(timer);
  }, [pull]);

  const loadPreview = useCallback(async () => {
    const body = await pipelineFetch(`/api/iec/pipeline/text?tab=${tab}&q=${encodeURIComponent(query)}`);
    return { count: body.count ?? 0, skipped: body.skipped ?? 0, recipients: body.recipients ?? [] };
  }, [tab, query]);

  return (
    <section className="iec-pipeline" data-testid="iec-pipeline-tab">
      <div className="iec-pipeline-toolbar">
        <label className="field saved-search">
          Search
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or phone" data-testid="iec-pipeline-search" />
        </label>
        {unlocked ? (
          <>
            <button className="btn btn-primary" type="button" data-testid="iec-text-pipeline" onClick={() => setTexting(true)}>
              Text pipeline
            </button>
            <button className="btn btn-ghost" type="button" onClick={() => setAdding((value) => !value)}>
              Add person
            </button>
          </>
        ) : (
          <button className="btn btn-primary" type="button" onClick={onUnlock}>
            Unlock to edit
          </button>
        )}
      </div>

      <div className="iec-stage-row" role="tablist" aria-label="Pipeline tabs">
        {TABS.map((item) => (
          <button
            key={item.id}
            className={`iec-chip${tab === item.id ? " is-active" : ""}`}
            type="button"
            data-testid={`iec-pipeline-${item.id}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
            <strong>{counts[item.id]}</strong>
          </button>
        ))}
      </div>

      {adding && unlocked && (
        <form
          className="iec-pipeline-card"
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSubmit) {
              setError(identity.firstName || identity.phone || "Enter a first name and a valid phone.");
              return;
            }
            if (prior && !ackPrior) {
              setError("Acknowledge the prior IEC submission before saving.");
              return;
            }
            void pipelineFetch("/api/iec/pipeline", {
              method: "POST",
              body: JSON.stringify({ ...form, office: "mesa", source: "staff", acknowledgePriorSubmit: Boolean(prior && ackPrior) }),
            })
              .then(() => {
                setForm({ firstName: "", lastName: "", phone: "", email: "", positionInterest: "", notes: "" });
                setAdding(false);
                return pull();
              })
              .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "That didn't save."));
          }}
        >
          <div className="form-grid">
            <label className="field">
              First name
              <input
                value={form.firstName}
                onChange={(event) => setForm({ ...form, firstName: event.target.value })}
                required
                data-testid="iec-pipeline-first-name"
              />
              {identity.firstName && <span className="iec-field-error">{identity.firstName}</span>}
            </label>
            <label className="field">
              Last name (optional)
              <input value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} />
            </label>
            <label className="field">
              Phone
              <input
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
                required
                data-testid="iec-pipeline-phone"
              />
              {identity.phone && form.phone !== "" && <span className="iec-field-error">{identity.phone}</span>}
              {!form.phone.trim() && <span className="iec-field-error">Enter a mobile phone number.</span>}
            </label>
            <label className="field">
              Email
              <input value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
            </label>
            <label className="field">
              Position interest
              <input value={form.positionInterest} onChange={(event) => setForm({ ...form, positionInterest: event.target.value })} />
            </label>
            <label className="field wide">
              Notes
              <textarea rows={2} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            </label>
          </div>
          {prior && <IecPriorFlag prior={prior} acknowledged={ackPrior} onAcknowledge={setAckPrior} />}
          <button className="btn btn-primary" type="submit" disabled={!canSubmit || Boolean(prior && !ackPrior)} data-testid="iec-pipeline-submit">
            Save to pipeline
          </button>
        </form>
      )}

      {error && <p className="form-error">{error}</p>}

      {people.length === 0 ? (
        <div className="empty">
          <h2>No one in this pipeline tab</h2>
          <p>People spoken to but not yet scheduled show up here.</p>
        </div>
      ) : (
        people.map((person) => (
          <article key={person.id} className="iec-pipeline-card" data-testid="iec-pipeline-card">
            <header>
              <strong>
                {person.firstName} {person.lastName}
                <IecPriorBadge prior={person.prior} />
              </strong>
              <span className="iec-chip">{person.status.replace("_", " ")}</span>
            </header>
            <p className="iec-pipeline-meta">
              {formatUsPhone(person.phone)}
              {person.positionInterest ? ` · ${person.positionInterest}` : ""}
              {person.dateSpokenTo ? ` · spoken to ${person.dateSpokenTo}` : ""}
            </p>
            {person.lastReply && <p className="iec-reply">Last reply: {person.lastReply}</p>}
            {person.notes && <p>{person.notes}</p>}
            {unlocked && person.status !== "moved" && (
              <button className="btn btn-primary" type="button" data-testid="iec-move-to-interview" onClick={() => onMoveToInterview(person)}>
                Move to interview
              </button>
            )}
          </article>
        ))
      )}

      {texting && (
        <div className="backdrop" onMouseDown={() => setTexting(false)}>
          <div className="dialog dialog-wide" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <IecBulkTextDialog
              unlocked={unlocked}
              onClose={() => setTexting(false)}
              onNeedUnlock={onUnlock}
              loadPreview={loadPreview}
              send={async (message) => {
                await pipelineFetch("/api/iec/pipeline/text", {
                  method: "POST",
                  body: JSON.stringify({ message, tab, query, confirm: true }),
                });
                await pull();
              }}
            />
          </div>
        </div>
      )}
    </section>
  );
}
