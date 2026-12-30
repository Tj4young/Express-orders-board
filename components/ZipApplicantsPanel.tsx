"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { formatTextedBadge } from "@/lib/bulkText";
import { formatUsPhone } from "@/lib/iec";
import { OFFICES } from "@/lib/offices";
import { formatPrettyDate, formatPrettyDateTime } from "@/lib/time";
import type { OfficeId } from "@/lib/types";
import { canSendZipApplicantToIec, zipInquiriesHref } from "@/lib/zipApplicants";
import { ZIP_STATUS_LABELS, type ZipApplicantView } from "@/lib/zipTypes";

import { useBoard } from "./BoardProvider";
import { BulkTextBar } from "./BulkTextBar";
import { BulkTextDialog } from "./BulkTextDialog";
import { PersonSelect, SelectAllHeader } from "./PersonSelect";
import { useOfficeTextingReady } from "./useOfficeTextingReady";
import { usePersonSelection } from "./usePersonSelection";
import { useVersionedPoll } from "./useVersionedPoll";
import "./bulk-text.css";
import "./zip-applicants.css";

const PASSCODE_KEY = "express-orders-passcode";
const AUTHOR_KEY = "express-scheduler-note-author";

async function zipFetch(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("Content-Type", "application/json");
  const passcode = typeof window === "undefined" ? "" : window.localStorage.getItem(PASSCODE_KEY) ?? "";
  if (passcode) headers.set("x-team-passcode", passcode);
  const response = await fetch(path, { ...init, headers, cache: "no-store" });
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    applicants?: ZipApplicantView[];
    postings?: Array<{ id: string; title: string }>;
    total?: number;
    applicant?: ZipApplicantView;
  };
  if (!response.ok) {
    const error = new Error(body.error || "That didn't save. Try again.") as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return body;
}

function statusClass(status: ZipApplicantView["status"]) {
  if (status === "new") return "zip-status is-new";
  if (status === "not_a_fit") return "zip-status is-fit";
  return "zip-status is-moved";
}

export function ZipApplicantsPanel({ office }: { office: OfficeId }) {
  const { unlocked, openUnlock } = useBoard();
  const [query, setQuery] = useState("");
  const [posting, setPosting] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [applicants, setApplicants] = useState<ZipApplicantView[]>([]);
  const [postings, setPostings] = useState<Array<{ id: string; title: string }>>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const [composeOpen, setComposeOpen] = useState(false);
  const visibleIds = useMemo(() => applicants.map((applicant) => applicant.id), [applicants]);
  const selection = usePersonSelection(visibleIds);
  const textingReady = useOfficeTextingReady(office, unlocked);

  const pull = useCallback(async () => {
    if (!unlocked) {
      setApplicants([]);
      setPostings([]);
      setTotal(0);
      return;
    }
    try {
      const params = new URLSearchParams({ office, q: query, posting, from, to });
      const body = await zipFetch(`/api/zip/applicants?${params.toString()}`);
      setApplicants(body.applicants ?? []);
      setPostings(body.postings ?? []);
      setTotal(body.total ?? 0);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "ZipRecruiter didn't load.");
    }
  }, [unlocked, office, query, posting, from, to]);

  useEffect(() => {
    if (!unlocked) void pull();
  }, [pull, unlocked]);

  useVersionedPoll(pull, office === "mesa" ? ["zipMesa", "pipeline", "iec"] : ["zipTempe", "tempePipeline"], unlocked);

  const emptyCopy = useMemo(() => {
    if (total === 0) return `No ZipRecruiter applicants for ${OFFICES[office].short} yet.`;
    return "Nothing matches those filters.";
  }, [office, total]);

  async function copyPhone(phone: string) {
    try {
      await navigator.clipboard.writeText(formatUsPhone(phone));
      setCopied(phone);
      window.setTimeout(() => setCopied(""), 1500);
    } catch {
      setCopied("");
    }
  }

  async function act(id: string, action: "move_to_inquiries" | "send_to_iec" | "not_a_fit") {
    setPendingId(id);
    try {
      const movedBy =
        typeof window === "undefined" ? "" : (window.localStorage.getItem(AUTHOR_KEY) ?? "").trim();
      await zipFetch(`/api/zip/applicants/${id}`, {
        method: "POST",
        body: JSON.stringify({ office, action, ...(movedBy ? { movedBy } : {}) }),
      });
      await pull();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That didn't save.");
    } finally {
      setPendingId(null);
    }
  }

  if (!unlocked) {
    return (
      <div className="zip-locked" data-testid="zip-locked">
        <h2>Unlock to see ZipRecruiter</h2>
        <p>{OFFICES[office].name} applicants stay on this desk. Enter the team passcode to open the list.</p>
        <button className="btn btn-primary" type="button" onClick={openUnlock}>
          Unlock
        </button>
      </div>
    );
  }

  return (
    <section className="zip-panel" data-testid="zip-panel">
      <div className="zip-toolbar">
        <label className="field saved-search">
          Search
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Name or phone"
            data-testid="zip-search"
          />
        </label>
        <label className="field">
          Posting
          <select value={posting} onChange={(event) => setPosting(event.target.value)} data-testid="zip-posting">
            <option value="all">All postings</option>
            {postings.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          From
          <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} data-testid="zip-from" />
        </label>
        <label className="field">
          To
          <input type="date" value={to} onChange={(event) => setTo(event.target.value)} data-testid="zip-to" />
        </label>
      </div>
      <p className="zip-count">
        {applicants.length} shown · {total} on this office · newest first
      </p>
      {applicants.length > 0 && (
        <SelectAllHeader
          visibleIds={visibleIds}
          selectedIds={selection.selectedIds}
          onToggle={selection.toggleVisible}
        />
      )}
      {error && <p className="form-error">{error}</p>}
      {applicants.length === 0 ? (
        <div className="empty">
          <h2>{emptyCopy}</h2>
          <p>Imported applicants stay on {OFFICES[office].short} only. Select people to text them from this desk.</p>
        </div>
      ) : (
        applicants.map((applicant) => (
          <article key={applicant.id} className="zip-card" data-testid="zip-card">
            <header>
              <PersonSelect
                id={applicant.id}
                name={applicant.name}
                checked={selection.selectedIds.has(applicant.id)}
                onChange={(checked) => selection.toggle(applicant.id, checked)}
              />
              <strong>
                {applicant.name}
                {applicant.lastTextedAt && (
                  <span className="bulk-texted" data-testid="texted-badge">
                    {formatTextedBadge(applicant.lastTextedAt)}
                  </span>
                )}
                {applicant.submittedBefore && (
                  <span className="zip-flag" data-testid="zip-submitted-before">
                    {applicant.submittedBefore.message}
                  </span>
                )}
              </strong>
              <span className={statusClass(applicant.status)}>{ZIP_STATUS_LABELS[applicant.status]}</span>
            </header>
            <div className="zip-phone-row">
              <a className="zip-phone" href={`tel:${applicant.phone}`} data-testid="zip-phone">
                {formatUsPhone(applicant.phone)}
              </a>
              <button
                className="btn btn-ghost zip-copy"
                type="button"
                data-testid="zip-copy-phone"
                onClick={() => void copyPhone(applicant.phone)}
              >
                {copied === applicant.phone ? "Copied" : "Copy"}
              </button>
            </div>
            {applicant.email && <p className="zip-meta">{applicant.email}</p>}
            <p className="zip-meta">
              {applicant.jobTitle || "Untitled posting"}
              {applicant.location ? ` · ${applicant.location}` : ""}
              {applicant.candidateUrl ? (
                <>
                  {" · "}
                  <a
                    className="zip-profile"
                    href={applicant.candidateUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="zip-profile"
                  >
                    ZipRecruiter profile
                  </a>
                </>
              ) : null}
            </p>
            <p className="zip-meta">
              Applied {formatPrettyDate(applicant.appliedAt.slice(0, 10))} · Pulled {formatPrettyDateTime(applicant.pulledAt)}
            </p>
            {applicant.status === "moved_to_inquiries" && (
              <p className="zip-meta">
                <a
                  className="zip-profile"
                  href={zipInquiriesHref(office)}
                  data-testid="zip-inquiries-link"
                >
                  Open Interviews · Inquiries
                </a>
              </p>
            )}
            {applicant.status === "new" && (
              <div className="zip-actions">
                <button
                  className="btn btn-primary"
                  type="button"
                  data-testid="zip-move-inquiries"
                  disabled={pendingId === applicant.id}
                  onClick={() => void act(applicant.id, "move_to_inquiries")}
                >
                  Move to Inquiries
                </button>
                {canSendZipApplicantToIec(office, applicant.jobTitle) && (
                  <button
                    className="btn btn-ghost"
                    type="button"
                    data-testid="zip-send-iec"
                    disabled={pendingId === applicant.id}
                    onClick={() => void act(applicant.id, "send_to_iec")}
                  >
                    Send to IEC
                  </button>
                )}
                <button
                  className="zip-not-fit"
                  type="button"
                  data-testid="zip-not-a-fit"
                  disabled={pendingId === applicant.id}
                  onClick={() => void act(applicant.id, "not_a_fit")}
                >
                  Not a fit
                </button>
              </div>
            )}
          </article>
        ))
      )}
      <BulkTextBar
        count={selection.selectedVisible.length}
        ready={textingReady}
        onText={() => setComposeOpen(true)}
        onClear={selection.clear}
      />
      {composeOpen && (
        <BulkTextDialog
          office={office}
          list="zip"
          ids={selection.selectedVisible}
          unlocked={unlocked}
          onNeedUnlock={openUnlock}
          onClose={() => setComposeOpen(false)}
          onSent={() => {
            void pull();
          }}
        />
      )}
    </section>
  );
}
