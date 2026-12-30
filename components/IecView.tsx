"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  IEC_DEFAULT_PAY,
  IEC_INTERVIEW_CONTACTS,
  IEC_POSITION_TYPES,
  IEC_STAGE_LABELS,
  IEC_START_CONTACTS,
  candidateName,
  candidateStage,
  defaultHireDetails,
  formatUsPhone,
  iecWeekdayName,
  isIecInterviewDay,
  upcomingIecInterviewDays,
} from "@/lib/iec";
import { DEFAULT_IEC_INFO } from "@/lib/iecInfo";
import { positionLabel } from "@/lib/iecOffices";
import { IEC_MESSAGE_KEYS, IEC_MESSAGE_LABELS, previewIecMessages } from "@/lib/iecTemplates";
import type {
  IecCandidate,
  IecCandidateInput,
  IecConfirmationStatus,
  IecHireDetails,
  IecInfo,
  IecMessageKey,
  IecMessageSendStatus,
  IecOutcome,
  IecPositionType,
} from "@/lib/iecTypes";
import { OFFICES } from "@/lib/offices";
import { formatPhoenixISODate, formatPrettyDateTime } from "@/lib/time";
import type { OfficeId, Recruiter } from "@/lib/types";

import type { PipelinePerson } from "@/lib/iecPipelineTypes";

import { useBoard } from "./BoardProvider";
import { interviewsCsv } from "@/lib/iecInterviews";
import type { PriorSummary } from "@/lib/iecPrior";
import { personSubmitErrors, personSubmitReady } from "@/lib/personIdentity";

import { IecClassBoard } from "./IecClassBoard";
import { IecInfoPanel } from "./IecInfoPanel";
import { IecInterviewsTable } from "./IecInterviewsTable";
import { IecPriorFlag } from "./IecPriorFlag";
import { IecPipelinePanel } from "./IecPipelinePanel";
import { SelectedTextBar } from "./SelectedTextBar";
import { OfficeBackdrop, PhotoCredit } from "./OfficeBackdrop";
import { useOffice } from "./OfficeProvider";
import { SiteHeader } from "./SiteHeader";
import "./iec-interviews.css";

const PASSCODE_KEY = "express-orders-passcode";

type Panel = { type: "add"; pipeline?: PipelinePerson } | { type: "detail"; id: string } | null;

function storedPasscode() {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(PASSCODE_KEY) ?? "";
}

async function iecFetch(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("Content-Type", "application/json");
  const passcode = storedPasscode();
  if (passcode) headers.set("x-team-passcode", passcode);
  const response = await fetch(path, { ...init, headers, cache: "no-store" });
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    candidates?: IecCandidate[];
    statsCandidates?: IecCandidate[];
    upcoming?: IecCandidate[];
    dates?: string[];
    total?: number;
    page?: number;
    pageSize?: number;
    candidate?: IecCandidate;
    prior?: PriorSummary | null;
    info?: IecInfo;
    mode?: "off" | "test" | "live";
    testPhone?: string;
    iecTextingEnabled?: boolean;
    channels?: { id: string; name: string; phone: string }[];
  };
  if (!response.ok) {
    const error = new Error(body.error || "That didn't save. Try again.") as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return body;
}

function emptyForm(office: OfficeId, recruiters: Recruiter[]): IecCandidateInput {
  const recruiterId = recruiters.find((person) => person.office === office)?.id ?? recruiters[0]?.id ?? "";
  const recruiterName = recruiters.find((person) => person.id === recruiterId)?.name ?? "";
  return {
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    office,
    positionType: "admissions",
    position: "Admissions",
    payRate: IEC_DEFAULT_PAY.admissions,
    recruiterId,
    expressInterviewDate: null,
    expressInterviewTime: null,
    expressContact: recruiterName,
    iecInterviewDate: null,
    iecInterviewTime: null,
    iecContact: "",
    dressCode: "BUSINESS CASUAL",
    notes: "",
  };
}

function fromCandidate(candidate: IecCandidate): IecCandidateInput {
  return {
    firstName: candidate.firstName,
    lastName: candidate.lastName,
    phone: formatUsPhone(candidate.phone),
    email: candidate.email,
    office: candidate.office,
    positionType: candidate.positionType,
    position: candidate.position,
    payRate: candidate.payRate,
    recruiterId: candidate.recruiterId,
    expressInterviewDate: candidate.expressInterviewDate,
    expressInterviewTime: candidate.expressInterviewTime,
    expressContact: candidate.expressContact,
    iecInterviewDate: candidate.iecInterviewDate,
    iecInterviewTime: candidate.iecInterviewTime,
    iecContact: candidate.iecContact,
    dressCode: candidate.dressCode,
    notes: candidate.notes,
  };
}

export function IecView({ section = "classes" }: { section?: "classes" | "history" }) {
  const router = useRouter();
  const { office: selectedOffice } = useOffice();
  const { state, unlocked, openUnlock, lock } = useBoard();
  const recruiters = useMemo(() => (state?.recruiters ?? []).filter((person) => person.office === "mesa"), [state]);
  const [candidates, setCandidates] = useState<Array<IecCandidate & { prior?: PriorSummary | null }>>([]);
  const [openedCandidate, setOpenedCandidate] = useState<(IecCandidate & { prior?: PriorSummary | null }) | null>(null);
  const [historyDates, setHistoryDates] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(40);
  const [dateFilter, setDateFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState<Panel>(null);
  const [tab, setTab] = useState<"tracker" | "pipeline" | "info">("tracker");
  const [info, setInfo] = useState<IecInfo>(DEFAULT_IEC_INFO);
  const [texting, setTexting] = useState<{ mode: "off" | "test" | "live"; testPhone: string; iecTextingEnabled: boolean }>({
    mode: "off",
    testPhone: "",
    iecTextingEnabled: false,
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const today = formatPhoenixISODate(new Date());

  useEffect(() => {
    if (selectedOffice !== "mesa") router.replace("/tempe");
  }, [selectedOffice, router]);

  const pull = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        window: section === "history" ? "history" : "upcoming",
        office: "mesa",
      });
      if (section === "history") {
        params.set("page", String(page));
        params.set("pageSize", String(pageSize));
        if (query.trim()) params.set("q", query.trim());
        if (dateFilter) params.set("iecDate", dateFilter);
      }
      const body = await iecFetch(`/api/iec/candidates?${params.toString()}`);
      const rows = (body.candidates ?? []).filter((candidate) => candidate.office === "mesa");
      setCandidates(rows);
      setOpenedCandidate((current) => {
        if (!current) return current;
        return rows.find((candidate) => candidate.id === current.id) ?? current;
      });
      setHistoryDates(body.dates ?? []);
      setTotal(body.total ?? rows.length);
      const infoBody = await iecFetch("/api/iec/info");
      if (infoBody.info) setInfo(infoBody.info);
      const status = await iecFetch("/api/iec/texting-status");
      setTexting({
        mode: status.mode ?? "off",
        testPhone: status.testPhone ?? "",
        iecTextingEnabled: status.iecTextingEnabled === true,
      });
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "The IEC list didn't load.");
    } finally {
      setLoading(false);
    }
  }, [section, page, pageSize, query, dateFilter]);

  useEffect(() => {
    void pull();
    const timer = window.setInterval(() => void pull(), 4000);
    return () => window.clearInterval(timer);
  }, [pull]);

  useEffect(() => {
    if (!panel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPanel(null);
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [panel]);

  const selected =
    panel?.type === "detail"
      ? candidates.find((item) => item.id === panel.id) ?? (openedCandidate?.id === panel.id ? openedCandidate : null)
      : null;

  function openCandidate(id: string) {
    const found = candidates.find((item) => item.id === id) ?? null;
    setOpenedCandidate(found);
    setPanel({ type: "detail", id });
  }

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const textingOff = !texting.iecTextingEnabled || texting.mode === "off";

  function toggleSelected(id: string) {
    setSelectedIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function toggleClass(ids: string[], selected: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (selected) next.add(id);
        else next.delete(id);
      }
      return [...next];
    });
  }

  function requireUnlock(next: Panel) {
    if (!unlocked) {
      openUnlock();
      return;
    }
    setPanel(next);
  }

  async function onUnauthorized(error: unknown) {
    const status = error && typeof error === "object" && "status" in error ? (error as { status?: number }).status : 0;
    if (status === 401) {
      lock();
      openUnlock();
    }
  }

  return (
    <div className="page page-office page-mesa">
      <OfficeBackdrop office="mesa" />
      <SiteHeader active="iec" />
      <main id="content" className="wrap board-main office-surface" data-testid="iec-tracker">
        <div className="page-intro">
          <div>
            <p className="eyebrow">International Education Corporation</p>
            <h1>{section === "history" ? "IEC history" : "Upcoming IEC classes"}</h1>
            <p className="lede">
              {section === "history"
                ? "Search past IEC interviews by name, phone, or class date."
                : "Today and later IEC class times, soonest first. Open a person to update confirmation, hire details, and notes."}
            </p>
          </div>
          <div className="intro-actions">
            {unlocked ? (
              <button
                className="btn btn-primary"
                type="button"
                data-testid="add-iec-candidate"
                onClick={() => requireUnlock({ type: "add" })}
              >
                + Add IEC candidate
              </button>
            ) : (
              <button className="btn btn-primary" type="button" onClick={openUnlock}>
                Unlock to edit
              </button>
            )}
          </div>
        </div>

        <p className={`iec-texting-banner iec-texting-${texting.mode}`} data-testid="iec-texting-banner">
          {texting.mode === "off" && "Texting mode: Off. Automatic texts stay paused until IEC_TEXTING_ENABLED=true."}
          {texting.mode === "test" && `Texting mode: Test. Every send goes to ${texting.testPhone || "the test phone"}.`}
          {texting.mode === "live" && "Texting mode: Live. Texts go to the candidate's mobile."}
        </p>

        <div className="iec-section-nav" role="tablist" aria-label="IEC pages">
          <Link
            href="/iec"
            className={`iec-chip${tab === "tracker" && section === "classes" ? " is-active" : ""}`}
            data-testid="iec-classes-tab"
            onClick={() => setTab("tracker")}
          >
            Upcoming classes
          </Link>
          <Link
            href="/iec/history"
            className={`iec-chip${tab === "tracker" && section === "history" ? " is-active" : ""}`}
            data-testid="iec-history-tab"
            onClick={() => setTab("tracker")}
          >
            History
          </Link>
          <button
            className={`iec-chip${tab === "pipeline" ? " is-active" : ""}`}
            type="button"
            data-testid="iec-pipeline-page-tab"
            onClick={() => setTab("pipeline")}
          >
            Pipeline
          </button>
          <button
            className={`iec-chip${tab === "info" ? " is-active" : ""}`}
            type="button"
            data-testid="iec-info-tab"
            onClick={() => setTab("info")}
          >
            IEC info
          </button>
        </div>

        {tab === "pipeline" ? (
          <IecPipelinePanel
            unlocked={unlocked}
            onUnlock={openUnlock}
            onMoveToInterview={(person) => requireUnlock({ type: "add", pipeline: person })}
          />
        ) : tab === "info" ? (
          <IecInfoPanel
            info={info}
            unlocked={unlocked}
            onSave={async (next) => {
              const saved = await iecFetch("/api/iec/info", { method: "PATCH", body: JSON.stringify(next) });
              if (saved.info) setInfo(saved.info);
            }}
          />
        ) : loading && candidates.length === 0 && section === "classes" ? (
          <div className="empty">
            <h2>Loading upcoming IEC classes…</h2>
          </div>
        ) : loadError && candidates.length === 0 && section === "classes" ? (
          <div className="empty">
            <h2>The IEC list can&apos;t load</h2>
            <p>{loadError}</p>
          </div>
        ) : section === "history" ? (
          <section className="iec-history" data-testid="iec-history">
            <div className="filters iec-filters iec-history-filters">
              <label className="field saved-search">
                Search
                <input
                  value={query}
                  onChange={(event) => {
                    setPage(1);
                    setQuery(event.target.value);
                  }}
                  placeholder="Name or phone"
                  data-testid="iec-search"
                />
              </label>
              <label className="field">
                Class date
                <select
                  value={dateFilter}
                  data-testid="iec-history-date"
                  onChange={(event) => {
                    setPage(1);
                    setDateFilter(event.target.value);
                  }}
                >
                  <option value="">All past dates</option>
                  {historyDates.map((day) => (
                    <option key={day} value={day}>
                      {iecWeekdayName(day)} · {day}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="btn btn-ghost"
                type="button"
                data-testid="iec-export-csv"
                onClick={() => {
                  void (async () => {
                    const rows: IecCandidate[] = [];
                    let nextPage = 1;
                    let totalRows = 0;
                    do {
                      const params = new URLSearchParams({
                        window: "history",
                        office: "mesa",
                        page: String(nextPage),
                        pageSize: "200",
                      });
                      if (query.trim()) params.set("q", query.trim());
                      if (dateFilter) params.set("iecDate", dateFilter);
                      const body = await iecFetch(`/api/iec/candidates?${params.toString()}`);
                      const batch = body.candidates ?? [];
                      rows.push(...batch);
                      totalRows = body.total ?? rows.length;
                      nextPage += 1;
                      if (batch.length === 0) break;
                    } while (rows.length < totalRows);
                    const csv = interviewsCsv(rows, (id) => recruiters.find((person) => person.id === id)?.name ?? "");
                    const blob = new Blob([csv], { type: "text/csv" });
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = "iec-history.csv";
                    link.click();
                    URL.revokeObjectURL(url);
                  })();
                }}
              >
                Export CSV
              </button>
            </div>
            {loading && candidates.length === 0 ? (
              <div className="empty">
                <h2>Loading IEC history…</h2>
              </div>
            ) : loadError && candidates.length === 0 ? (
              <div className="empty">
                <h2>IEC history can&apos;t load</h2>
                <p>{loadError}</p>
              </div>
            ) : candidates.length === 0 ? (
              <div className="empty" data-testid="iec-history-empty">
                <h2>No past interviews match</h2>
                <p>Try another name, phone, or class date.</p>
              </div>
            ) : (
              <>
                <IecInterviewsTable
                  candidates={candidates}
                  recruiters={recruiters}
                  today={today}
                  unlocked={unlocked}
                  selectedIds={selectedSet}
                  onToggle={toggleSelected}
                  onToggleClass={toggleClass}
                  onOpen={openCandidate}
                  onPatch={async (id, body) => {
                    if (!unlocked) {
                      openUnlock();
                      return;
                    }
                    try {
                      await iecFetch(`/api/iec/candidates/${id}`, { method: "PATCH", body: JSON.stringify(body) });
                      await pull();
                    } catch (error) {
                      await onUnauthorized(error);
                    }
                  }}
                />
                <div className="iec-pager" data-testid="iec-pager">
                  <button className="btn btn-ghost" type="button" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
                    Previous
                  </button>
                  <span>
                    Page {page} · {total} matching
                  </span>
                  <button
                    className="btn btn-ghost"
                    type="button"
                    disabled={page * pageSize >= total}
                    onClick={() => setPage((value) => value + 1)}
                  >
                    Next
                  </button>
                </div>
              </>
            )}
          </section>
        ) : (
          <IecClassBoard
            candidates={candidates}
            today={today}
            unlocked={unlocked}
            selectedIds={selectedSet}
            onToggle={toggleSelected}
            onToggleClass={toggleClass}
            onOpen={openCandidate}
            onPatch={async (id, body) => {
              if (!unlocked) {
                openUnlock();
                return;
              }
              try {
                await iecFetch(`/api/iec/candidates/${id}`, { method: "PATCH", body: JSON.stringify(body) });
                await pull();
              } catch (error) {
                await onUnauthorized(error);
              }
            }}
          />
        )}
        {tab === "tracker" && (
          <SelectedTextBar
            selectedCount={selectedIds.length}
            textingOff={textingOff}
            unlocked={unlocked}
            previewFirstName={candidates.find((candidate) => selectedSet.has(candidate.id))?.firstName}
            onClear={() => setSelectedIds([])}
            onNeedUnlock={openUnlock}
            onSend={async (message) => {
              await iecFetch("/api/iec/candidates/text", {
                method: "POST",
                body: JSON.stringify({ ids: selectedIds, message, confirm: true }),
              });
              setSelectedIds([]);
            }}
          />
        )}
        <PhotoCredit office="mesa" />
      </main>

      {panel && (
        <div className="backdrop" onMouseDown={() => setPanel(null)}>
          <div
            className="dialog dialog-wide"
            role="dialog"
            aria-modal="true"
            onMouseDown={(event) => event.stopPropagation()}
          >
            {panel.type === "add" && (
              <CandidateForm
                title="Add IEC candidate"
                recruiters={recruiters}
                initial={
                  panel.pipeline
                    ? {
                        ...emptyForm("mesa", recruiters),
                        firstName: panel.pipeline.firstName,
                        lastName: panel.pipeline.lastName,
                        phone: formatUsPhone(panel.pipeline.phone),
                        email: panel.pipeline.email,
                        notes: panel.pipeline.notes,
                        position: panel.pipeline.positionInterest || "Admissions",
                      }
                    : emptyForm("mesa", recruiters)
                }
                today={today}
                submitLabel="Add candidate"
                onCancel={() => setPanel(null)}
                onSave={async (input) => {
                  try {
                    const saved = await iecFetch("/api/iec/candidates", { method: "POST", body: JSON.stringify(input) });
                    if (panel.pipeline && saved.candidate?.id) {
                      await iecFetch(`/api/iec/pipeline/${panel.pipeline.id}/move`, {
                        method: "POST",
                        body: JSON.stringify({ candidateId: saved.candidate.id }),
                      });
                    }
                    await pull();
                    setPanel(null);
                  } catch (error) {
                    await onUnauthorized(error);
                    throw error;
                  }
                }}
              />
            )}
            {panel.type === "detail" && selected && (
              <CandidateDetail
                candidate={selected}
                recruiters={recruiters}
                unlocked={unlocked}
                today={today}
                onUnlock={openUnlock}
                onClose={() => setPanel(null)}
                onSave={async (body) => {
                  try {
                    await iecFetch(`/api/iec/candidates/${selected.id}`, {
                      method: "PATCH",
                      body: JSON.stringify(body),
                    });
                    await pull();
                  } catch (error) {
                    await onUnauthorized(error);
                    throw error;
                  }
                }}
                info={info}
                onSend={async (message, resend) => {
                  try {
                    await iecFetch(`/api/iec/candidates/${selected.id}/send`, {
                      method: "POST",
                      body: JSON.stringify({ message, resend }),
                    });
                    await pull();
                  } catch (error) {
                    await onUnauthorized(error);
                    throw error;
                  }
                }}
                onMessage={async (message, status) => {
                  try {
                    await iecFetch(`/api/iec/candidates/${selected.id}/messages`, {
                      method: "PATCH",
                      body: JSON.stringify({ message, status }),
                    });
                    await pull();
                  } catch (error) {
                    await onUnauthorized(error);
                    throw error;
                  }
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn btn-ghost"
      type="button"
      data-testid="iec-copy-preview"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        });
      }}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function CandidateForm({
  title,
  recruiters,
  initial,
  today,
  submitLabel,
  onCancel,
  onSave,
  showHeading = true,
  excludeId,
}: {
  title: string;
  recruiters: Recruiter[];
  initial: IecCandidateInput;
  today: string;
  submitLabel: string;
  onCancel: () => void;
  onSave: (input: IecCandidateInput & { acknowledgePriorSubmit?: boolean }) => Promise<void>;
  showHeading?: boolean;
  excludeId?: string;
}) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const identity = personSubmitErrors(form.firstName, form.phone);
  const canSubmit = personSubmitReady(form.firstName, form.phone);
  const [prior, setPrior] = useState<PriorSummary | null>(null);
  const [ackPrior, setAckPrior] = useState(false);
  const days = useMemo(() => {
    const upcoming = upcomingIecInterviewDays(today, 16);
    if (form.iecInterviewDate && !upcoming.includes(form.iecInterviewDate) && isIecInterviewDay(form.iecInterviewDate)) {
      return [form.iecInterviewDate, ...upcoming];
    }
    return upcoming;
  }, [form.iecInterviewDate, today]);

  const officeRecruiters = useMemo(() => {
    return [...recruiters].sort((a, b) => {
      if (a.office === form.office && b.office !== form.office) return -1;
      if (b.office === form.office && a.office !== form.office) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [recruiters, form.office]);

  function set<K extends keyof IecCandidateInput>(key: K, value: IecCandidateInput[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  useEffect(() => {
    if (!canSubmit) {
      setPrior(null);
      return;
    }
    const params = new URLSearchParams({
      firstName: form.firstName,
      lastName: form.lastName,
      phone: form.phone,
    });
    if (excludeId) params.set("excludeId", excludeId);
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
  }, [canSubmit, form.firstName, form.lastName, form.phone, excludeId]);

  return (
    <form
      data-testid="iec-candidate-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSubmit) {
          setError(identity.firstName || identity.phone || "Enter a first name and a valid phone.");
          return;
        }
        if (form.iecInterviewDate && !isIecInterviewDay(form.iecInterviewDate)) {
          setError("IEC only interviews on Tuesday, Thursday, and Friday.");
          return;
        }
        if (prior && !ackPrior) {
          setError("Acknowledge the prior IEC submission before saving.");
          return;
        }
        setBusy(true);
        setError("");
        void onSave({
          ...form,
          expressInterviewDate: form.expressInterviewDate || null,
          expressInterviewTime: form.expressInterviewTime || null,
          iecInterviewDate: form.iecInterviewDate || null,
          iecInterviewTime: form.iecInterviewTime || null,
          acknowledgePriorSubmit: Boolean(prior && ackPrior),
        })
          .catch((reason: unknown) => {
            setError(reason instanceof Error ? reason.message : "That didn't save.");
          })
          .finally(() => setBusy(false));
      }}
    >
      {showHeading && (
        <>
          <p className="eyebrow">IEC pipeline</p>
          <h2>{title}</h2>
        </>
      )}
      <p className="hint">IEC interviews only on Tuesday, Thursday, and Friday. Mobile numbers save as US E.164.</p>
      <div className="form-grid">
        <label className="field">
          First name
          <input
            value={form.firstName}
            onChange={(event) => set("firstName", event.target.value)}
            required
            data-testid="iec-first-name"
          />
          {identity.firstName && <span className="iec-field-error">{identity.firstName}</span>}
        </label>
        <label className="field">
          Last name (optional)
          <input value={form.lastName} onChange={(event) => set("lastName", event.target.value)} />
        </label>
        <label className="field">
          Mobile phone
          <input
            type="tel"
            inputMode="tel"
            value={form.phone}
            onChange={(event) => set("phone", event.target.value)}
            placeholder="(480) 555-0101"
            required
            data-testid="iec-phone"
          />
          {identity.phone && <span className="iec-field-error">{identity.phone}</span>}
        </label>
        <label className="field">
          Email (optional)
          <input type="email" value={form.email} onChange={(event) => set("email", event.target.value)} />
        </label>
        <input type="hidden" value="mesa" readOnly />
        <label className="field">
          Recruiter
          <select
            value={form.recruiterId}
            onChange={(event) => {
              const recruiterId = event.target.value;
              const recruiterName = recruiters.find((person) => person.id === recruiterId)?.name ?? "";
              setForm((current) => ({
                ...current,
                recruiterId,
                expressContact:
                  !current.expressContact || current.expressContact === recruiters.find((person) => person.id === current.recruiterId)?.name
                    ? recruiterName
                    : current.expressContact,
              }));
            }}
          >
            {officeRecruiters.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name} · {OFFICES[person.office].short}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          IEC position type
          <select
            value={form.positionType}
            data-testid="iec-position-type"
            onChange={(event) => {
              const positionType = event.target.value as IecPositionType;
              setForm((current) => ({
                ...current,
                positionType,
                position: positionType === "other" ? current.position : positionLabel(positionType),
                payRate: IEC_DEFAULT_PAY[positionType] || current.payRate,
              }));
            }}
          >
            {IEC_POSITION_TYPES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Pay
          <input value={form.payRate} onChange={(event) => set("payRate", event.target.value)} />
        </label>
        {form.positionType === "other" && (
          <label className="field wide">
            Position
            <input value={form.position} onChange={(event) => set("position", event.target.value)} required />
          </label>
        )}
        <label className="field">
          Express interview date (optional)
          <input
            type="date"
            value={form.expressInterviewDate ?? ""}
            onChange={(event) => set("expressInterviewDate", event.target.value || null)}
          />
        </label>
        <label className="field">
          Express interview time
          <input
            type="time"
            value={form.expressInterviewTime ?? ""}
            onChange={(event) => set("expressInterviewTime", event.target.value || null)}
          />
        </label>
        <label className="field wide">
          Express contact (ask for)
          <input
            value={form.expressContact}
            onChange={(event) => set("expressContact", event.target.value)}
            placeholder="Defaults to the recruiter"
          />
        </label>
        <label className="field">
          IEC interview date
          <select
            value={form.iecInterviewDate ?? ""}
            data-testid="iec-interview-date"
            onChange={(event) => set("iecInterviewDate", event.target.value || null)}
          >
            <option value="">Not scheduled yet</option>
            {days.map((day) => (
              <option key={day} value={day}>
                {iecWeekdayName(day)} · {day}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          IEC interview time
          <input
            type="time"
            value={form.iecInterviewTime ?? ""}
            onChange={(event) => set("iecInterviewTime", event.target.value || null)}
          />
        </label>
        <label className="field">
          Ask for at IEC interview
          <input
            list="iec-interview-contacts"
            value={form.iecContact}
            onChange={(event) => set("iecContact", event.target.value)}
          />
          <datalist id="iec-interview-contacts">
            {IEC_INTERVIEW_CONTACTS.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
        <label className="field">
          Dress code
          <input value={form.dressCode} onChange={(event) => set("dressCode", event.target.value)} />
        </label>
        <label className="field wide">
          Notes
          <textarea rows={3} value={form.notes} onChange={(event) => set("notes", event.target.value)} />
        </label>
      </div>
      {prior && <IecPriorFlag prior={prior} acknowledged={ackPrior} onAcknowledge={setAckPrior} />}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button className="btn btn-ghost" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-primary" type="submit" disabled={busy || !canSubmit || Boolean(prior && !ackPrior)} data-testid="iec-candidate-submit">
          {busy ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}

function CandidateDetail({
  candidate,
  recruiters,
  unlocked,
  today,
  onUnlock,
  onClose,
  onSave,
  onMessage,
  onSend,
  info,
}: {
  candidate: IecCandidate;
  recruiters: Recruiter[];
  unlocked: boolean;
  today: string;
  info: IecInfo;
  onUnlock: () => void;
  onClose: () => void;
  onSave: (body: Record<string, unknown>) => Promise<void>;
  onMessage: (message: IecMessageKey, status: IecMessageSendStatus) => Promise<void>;
  onSend: (message: IecMessageKey, resend: boolean) => Promise<void>;
}) {
  const [confirmationStatus, setConfirmationStatus] = useState<IecConfirmationStatus>(candidate.confirmationStatus);
  const [outcome, setOutcome] = useState<IecOutcome>(candidate.outcome);
  const [hire, setHire] = useState<IecHireDetails>(candidate.hireDetails ?? defaultHireDetails(candidate));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const recruiterName = recruiters.find((person) => person.id === candidate.recruiterId)?.name ?? "";
  const previews = previewIecMessages(
    {
      ...candidate,
      confirmationStatus,
      outcome,
      hireDetails: outcome === "hired" ? hire : candidate.hireDetails,
    },
    recruiterName,
    info,
  );

  useEffect(() => {
    setConfirmationStatus(candidate.confirmationStatus);
    setOutcome(candidate.outcome);
    setHire(candidate.hireDetails ?? defaultHireDetails(candidate));
  }, [candidate]);

  return (
    <div data-testid="iec-detail-panel">
      <p className="eyebrow">{IEC_STAGE_LABELS[candidateStage(candidate)]}</p>
      <h2>{candidateName(candidate)}</h2>
      {candidate.lastReplyText && (
        <p className="banner" data-testid="iec-last-reply">
          {candidate.confirmationStatus === "pending" && !candidate.startConfirmed
            ? `Replied: ${candidate.lastReplyText}`
            : `Last reply: ${candidate.lastReplyText}`}
          {candidate.lastReplyAt ? ` · ${formatPrettyDateTime(candidate.lastReplyAt)}` : ""}
        </p>
      )}
      {!unlocked && (
        <p className="hint">
          Unlock with the team passcode to edit this candidate.{" "}
          <button className="btn btn-ghost" type="button" onClick={onUnlock}>
            Unlock
          </button>
        </p>
      )}
      <CandidateForm
        key={candidate.updatedAt}
        title="Candidate details"
        showHeading={false}
        recruiters={recruiters}
        initial={fromCandidate(candidate)}
        today={today}
        submitLabel="Save candidate"
        excludeId={candidate.id}
        onCancel={onClose}
        onSave={async (input) => {
          if (!unlocked) {
            onUnlock();
            throw new Error("Unlock with the team passcode to save.");
          }
          setBusy(true);
          setError("");
          try {
            await onSave({
              ...input,
              confirmationStatus,
              outcome,
              hireDetails: outcome === "hired" ? hire : candidate.hireDetails,
            });
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : "That didn't save.");
            throw reason;
          } finally {
            setBusy(false);
          }
        }}
      />

      <section className="iec-detail-block">
        <h3>Reminder reply</h3>
        <label className="field">
          Candidate confirmation
          <select
            value={confirmationStatus}
            disabled={!unlocked}
            data-testid="iec-confirmation"
            onChange={(event) => setConfirmationStatus(event.target.value as IecConfirmationStatus)}
          >
            <option value="pending">Pending</option>
            <option value="confirmed">Confirmed</option>
            <option value="declined">Declined / not confirmed</option>
          </select>
        </label>
        <label className="field">
          IEC outcome
          <select
            value={outcome}
            disabled={!unlocked}
            data-testid="iec-outcome"
            onChange={(event) => {
              const next = event.target.value as IecOutcome;
              setOutcome(next);
              if (next === "hired") {
                setHire((current) => ({
                  ...defaultHireDetails(candidate),
                  ...current,
                  startTime: current.startTime || defaultHireDetails(candidate).startTime,
                  arriveBy: current.arriveBy || defaultHireDetails(candidate).arriveBy,
                  hours: current.hours || defaultHireDetails(candidate).hours,
                  payRate: current.payRate || candidate.payRate,
                  reportToLocation: current.reportToLocation || defaultHireDetails(candidate).reportToLocation,
                }));
              }
            }}
          >
            <option value="pending">Pending</option>
            <option value="hired">Hired</option>
            <option value="not_selected">Not selected</option>
            <option value="no_show">No-show</option>
            <option value="withdrew">Withdrew</option>
          </select>
        </label>
      </section>

      <p className="hint">Save candidate to keep confirmation, outcome, and hire details.</p>
      {outcome === "hired" && (
        <section className="iec-detail-block" data-testid="iec-hire-details">
          <h3>Hire details</h3>
          <div className="form-grid">
            <label className="field">
              Start date
              <input
                type="date"
                value={hire.startDate}
                disabled={!unlocked}
                onChange={(event) => setHire((current) => ({ ...current, startDate: event.target.value }))}
              />
            </label>
            <label className="field">
              Start time
              <input
                type="time"
                value={hire.startTime}
                disabled={!unlocked}
                onChange={(event) => setHire((current) => ({ ...current, startTime: event.target.value }))}
              />
            </label>
            <label className="field">
              Arrive by
              <input
                value={hire.arriveBy}
                disabled={!unlocked}
                onChange={(event) => setHire((current) => ({ ...current, arriveBy: event.target.value }))}
              />
            </label>
            <label className="field">
              Ask for on start day
              <input
                list="iec-start-contacts"
                value={hire.startContact}
                disabled={!unlocked}
                onChange={(event) =>
                  setHire((current) => ({
                    ...current,
                    startContact: event.target.value,
                    reportToContact: event.target.value,
                  }))
                }
              />
              <datalist id="iec-start-contacts">
                {IEC_START_CONTACTS.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </label>
            <label className="field wide">
              Report-to location / address
              <input
                value={hire.reportToLocation}
                disabled={!unlocked}
                onChange={(event) => setHire((current) => ({ ...current, reportToLocation: event.target.value }))}
              />
            </label>
            <label className="field">
              Pay rate
              <input
                value={hire.payRate}
                disabled={!unlocked}
                onChange={(event) => setHire((current) => ({ ...current, payRate: event.target.value }))}
              />
            </label>
            <label className="field wide">
              Hours / schedule
              <input
                value={hire.hours}
                disabled={!unlocked}
                onChange={(event) =>
                  setHire((current) => ({ ...current, hours: event.target.value, shift: event.target.value }))
                }
              />
            </label>
            <label className="field wide">
              Hire notes
              <textarea
                rows={2}
                value={hire.notes}
                disabled={!unlocked}
                onChange={(event) => setHire((current) => ({ ...current, notes: event.target.value }))}
              />
            </label>
          </div>
        </section>
      )}

      <section className="iec-detail-block" data-testid="iec-message-previews">
        <h3>Message previews</h3>
        <p className="hint">Preview the text, then Send now or Resend. Automatic sends stay off until texting is enabled.</p>
        {error && (
          <p className="form-error" role="alert" data-testid="iec-send-error">
            {error}
          </p>
        )}
        {IEC_MESSAGE_KEYS.filter((key) => {
          if (key === "notSelected") return outcome === "not_selected";
          if (key === "interviewNoShow") return outcome === "no_show";
          return true;
        }).map((key) => {
          const status = candidate.messages[key] ?? {
            status: "not_sent" as const,
            at: null,
            whippyMessageId: null,
            needsResend: false,
            error: null,
          };
          return (
            <article key={key} className="iec-message-card">
              <header>
                <strong>{IEC_MESSAGE_LABELS[key]}</strong>
                <span>
                  {status.status.replace("_", " ")}
                  {status.at ? ` · ${formatPrettyDateTime(status.at)}` : ""}
                  {status.whippyMessageId ? ` · ${status.whippyMessageId}` : ""}
                </span>
              </header>
              {status.needsResend && <p className="banner">IEC interview time changed after this text was sent. Resend if the candidate needs the new time.</p>}
              {status.error && <p className="form-error">{status.error}</p>}
              <pre className="iec-message-preview">{previews[key]}</pre>
              <div className="iec-message-actions">
                <CopyButton text={previews[key]} />
                {unlocked && (
                  <button
                    className="btn btn-primary"
                    type="button"
                    data-testid={`iec-send-${key}`}
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      setError("");
                      void onSend(key, status.status === "sent")
                        .catch((reason: unknown) => {
                          setError(reason instanceof Error ? reason.message : "That text didn't send.");
                        })
                        .finally(() => setBusy(false));
                    }}
                  >
                    {status.status === "sent" ? "Resend" : "Send now"}
                  </button>
                )}
                {unlocked &&
                  (["not_sent", "sent", "failed"] as IecMessageSendStatus[]).map((value) => (
                    <button
                      key={value}
                      className={`btn ${status.status === value ? "btn-primary" : "btn-ghost"}`}
                      type="button"
                      disabled={busy}
                      onClick={() => void onMessage(key, value)}
                    >
                      {value.replace("_", " ")}
                    </button>
                  ))}
              </div>
            </article>
          );
        })}
      </section>

      <section className="iec-detail-block" data-testid="iec-activity-log">
        <h3>Activity</h3>
        <ol className="iec-activity">
          {[...candidate.activity].reverse().map((entry) => (
            <li key={entry.id}>
              <strong>{formatPrettyDateTime(entry.at)}</strong>
              <span>{entry.summary}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
