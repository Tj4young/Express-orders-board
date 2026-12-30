"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  IEC_DEFAULT_PAY,
  IEC_INTERVIEW_CONTACTS,
  IEC_POSITION_TYPES,
  IEC_STAGE_LABELS,
  IEC_STAGES,
  IEC_START_CONTACTS,
  candidateName,
  candidateStage,
  defaultHireDetails,
  formatUsPhone,
  iecWeekdayName,
  isIecInterviewDay,
  matchesSearch,
  upcomingIecInterviewDays,
} from "@/lib/iec";
import { DEFAULT_IEC_INFO } from "@/lib/iecInfo";
import { positionLabel } from "@/lib/iecOffices";
import { IEC_MESSAGE_KEYS, IEC_MESSAGE_LABELS, previewIecMessages } from "@/lib/iecTemplates";
import { addDays, startOfPhoenixWeek } from "@/lib/time";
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
  IecStage,
} from "@/lib/iecTypes";
import { OFFICES } from "@/lib/offices";
import { formatPhoenixISODate, formatPrettyDateTime } from "@/lib/time";
import type { OfficeId, Recruiter } from "@/lib/types";

import type { IecListWindow } from "@/lib/iecTypes";
import type { PipelinePerson } from "@/lib/iecPipelineTypes";

import { useBoard } from "./BoardProvider";
import { interviewsCsv } from "@/lib/iecInterviews";
import type { PriorSummary } from "@/lib/iecPrior";
import { personSubmitErrors, personSubmitReady } from "@/lib/personIdentity";

import { IecInfoPanel } from "./IecInfoPanel";
import { IecInterviewsTable } from "./IecInterviewsTable";
import { IecPriorBadge, IecPriorFlag } from "./IecPriorFlag";
import { IecPipelinePanel } from "./IecPipelinePanel";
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
    total?: number;
    page?: number;
    pageSize?: number;
    candidate?: IecCandidate;
    prior?: PriorSummary | null;
    info?: IecInfo;
    mode?: "off" | "test" | "live";
    testPhone?: string;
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

export function IecView() {
  const { state, unlocked, openUnlock, lock } = useBoard();
  const recruiters = useMemo(() => state?.recruiters ?? [], [state]);
  const [candidates, setCandidates] = useState<Array<IecCandidate & { prior?: PriorSummary | null }>>([]);
  const [statsCandidates, setStatsCandidates] = useState<IecCandidate[]>([]);
  const [upcomingRows, setUpcomingRows] = useState<IecCandidate[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(40);
  const [windowFilter, setWindowFilter] = useState<IecListWindow>("recent");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [office, setOffice] = useState<OfficeId | "all">("all");
  const [stage, setStage] = useState<IecStage | "all">("all");
  const [panel, setPanel] = useState<Panel>(null);
  const [tab, setTab] = useState<"tracker" | "pipeline" | "info">("tracker");
  const [trackerView, setTrackerView] = useState<"interviews" | "cards">("interviews");
  const [info, setInfo] = useState<IecInfo>(DEFAULT_IEC_INFO);
  const [texting, setTexting] = useState<{ mode: "off" | "test" | "live"; testPhone: string; channelConfigured: boolean }>({
    mode: "off",
    testPhone: "",
    channelConfigured: false,
  });
  const [channels, setChannels] = useState<{ id: string; name: string; phone: string }[]>([]);
  const today = formatPhoenixISODate(new Date());

  const pull = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        window: windowFilter,
        page: String(page),
        pageSize: String(pageSize),
      });
      if (query.trim()) params.set("q", query.trim());
      if (office !== "all") params.set("office", office);
      if (stage !== "all") params.set("stage", stage);
      const body = await iecFetch(`/api/iec/candidates?${params.toString()}`);
      setCandidates(body.candidates ?? []);
      setStatsCandidates(body.statsCandidates ?? body.candidates ?? []);
      setUpcomingRows(body.upcoming ?? []);
      setTotal(body.total ?? body.candidates?.length ?? 0);
      const infoBody = await iecFetch("/api/iec/info");
      if (infoBody.info) setInfo(infoBody.info);
      const status = await iecFetch("/api/iec/texting-status");
      setTexting({
        mode: status.mode ?? "off",
        testPhone: status.testPhone ?? "",
        channelConfigured: Boolean((status as { channelConfigured?: boolean }).channelConfigured),
      });
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "The IEC list didn't load.");
    } finally {
      setLoading(false);
    }
  }, [windowFilter, page, pageSize, query, office, stage]);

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

  const visible = candidates;

  const grouped = useMemo(() => {
    return IEC_STAGES.map((key) => ({
      key,
      label: IEC_STAGE_LABELS[key],
      rows: visible.filter((candidate) => candidateStage(candidate) === key),
    })).filter((group) => group.rows.length > 0);
  }, [visible]);

  const upcoming = useMemo(() => {
    const rows = upcomingRows.filter((candidate) => {
      if (!candidate.iecInterviewDate || candidate.iecInterviewDate < today) return false;
      if (candidate.outcome !== "pending") return false;
      if (candidate.confirmationStatus === "declined") return false;
      if (office !== "all" && candidate.office !== office) return false;
      return matchesSearch(candidate, query);
    });
    const byDate = new Map<string, IecCandidate[]>();
    for (const candidate of rows) {
      const date = candidate.iecInterviewDate as string;
      const list = byDate.get(date) ?? [];
      list.push(candidate);
      byDate.set(date, list);
    }
    return [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, list]) => ({
        date,
        weekday: iecWeekdayName(date),
        rows: list.sort((a, b) => (a.iecInterviewTime ?? "").localeCompare(b.iecInterviewTime ?? "")),
      }));
  }, [upcomingRows, office, query, today]);

  const selected =
    panel?.type === "detail"
      ? candidates.find((item) => item.id === panel.id) ?? statsCandidates.find((item) => item.id === panel.id) ?? null
      : null;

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
    <div className="page">
      <SiteHeader active="iec" />
      <main id="content" className="wrap board-main" data-testid="iec-tracker">
        <div className="page-intro">
          <div>
            <p className="eyebrow">International Education Corporation</p>
            <h1>IEC interviews</h1>
            <p className="lede">
              Track Express candidates from the internal interview through IEC&apos;s Tuesday, Thursday, and Friday
              interviews, the morning-before reminder, and hire start details.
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

        <div className="iec-stage-row" role="tablist" aria-label="IEC pages">
          <button className={`iec-chip${tab === "tracker" ? " is-active" : ""}`} type="button" onClick={() => setTab("tracker")}>
            Tracker
          </button>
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
        ) : (
          <>
        <IecStats candidates={statsCandidates} today={today} />

        {unlocked && !texting.channelConfigured && (
          <div className="iec-day-card" data-testid="iec-channel-helper">
            <p className="eyebrow">Whippy channel</p>
            <p>WHIPPY_CHANNEL_ID is not set. Unlock and list channels, then save the Mesa channel id in Vercel.</p>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => {
                void iecFetch("/api/iec/channels")
                  .then((body) => setChannels(body.channels ?? []))
                  .catch((error: unknown) => setLoadError(error instanceof Error ? error.message : "Channels didn't load."));
              }}
            >
              List Whippy channels
            </button>
            {channels.length > 0 && (
              <ul>
                {channels.map((channel) => (
                  <li key={channel.id}>
                    {channel.name} · {channel.phone} · {channel.id}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="filters iec-filters">
          <label className="field saved-search">
            Search
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Name or phone"
              data-testid="iec-search"
            />
          </label>
          <label className="field">
            History
            <select
              value={windowFilter}
              data-testid="iec-window-filter"
              onChange={(event) => {
                setPage(1);
                setWindowFilter(event.target.value as IecListWindow);
              }}
            >
              <option value="recent">Upcoming + last 30 days</option>
              <option value="past">Past</option>
              <option value="all">All</option>
            </select>
          </label>
          <label className="field">
            Office
            <select
              value={office}
              data-testid="iec-office-filter"
              onChange={(event) => setOffice(event.target.value as OfficeId | "all")}
            >
              <option value="all">Both offices</option>
              <option value="tempe">Tempe</option>
              <option value="mesa">Mesa</option>
            </select>
          </label>
        </div>

        <div className="iec-interviews-toolbar">
          <button
            className={`iec-chip${trackerView === "interviews" ? " is-active" : ""}`}
            type="button"
            data-testid="iec-view-interviews"
            onClick={() => setTrackerView("interviews")}
          >
            Interviews
          </button>
          <button
            className={`iec-chip${trackerView === "cards" ? " is-active" : ""}`}
            type="button"
            data-testid="iec-view-cards"
            onClick={() => setTrackerView("cards")}
          >
            Cards
          </button>
          <button
            className="btn btn-ghost"
            type="button"
            data-testid="iec-export-csv"
            onClick={() => {
              const params = new URLSearchParams({ window: windowFilter });
              if (query.trim()) params.set("q", query.trim());
              if (office !== "all") params.set("office", office);
              if (stage !== "all") params.set("stage", stage);
              void iecFetch(`/api/iec/candidates?${params.toString()}`).then((body) => {
                const csv = interviewsCsv(body.candidates ?? [], (id) => recruiters.find((person) => person.id === id)?.name ?? "");
                const blob = new Blob([csv], { type: "text/csv" });
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.href = url;
                link.download = "iec-interviews.csv";
                link.click();
                URL.revokeObjectURL(url);
              });
            }}
          >
            Export CSV
          </button>
        </div>

        <div className="iec-stage-row" role="tablist" aria-label="Filter by stage">
          <button
            className={`iec-chip${stage === "all" ? " is-active" : ""}`}
            type="button"
            onClick={() => setStage("all")}
          >
            All
            <strong>{total}</strong>
          </button>
          {IEC_STAGES.map((key) => (
            <button
              key={key}
              className={`iec-chip iec-chip-${key}${stage === key ? " is-active" : ""}`}
              type="button"
              data-testid={`iec-stage-${key}`}
              onClick={() => setStage(key)}
            >
              {IEC_STAGE_LABELS[key]}
              <strong>{statsCandidates.filter((candidate) => candidateStage(candidate) === key).length}</strong>
            </button>
          ))}
        </div>

        {loading && candidates.length === 0 ? (
          <div className="empty">
            <h2>Loading IEC candidates…</h2>
          </div>
        ) : loadError && candidates.length === 0 ? (
          <div className="empty">
            <h2>The IEC list can&apos;t load</h2>
            <p>{loadError}</p>
          </div>
        ) : (
          trackerView === "interviews" ? (
            <>
              <IecInterviewsTable
                candidates={candidates}
                recruiters={recruiters}
                today={today}
                unlocked={unlocked}
                onOpen={(id) => setPanel({ type: "detail", id })}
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
          ) : (
          <>
            <section className="iec-upcoming" data-testid="iec-upcoming">
              <div className="section-head">
                <h2>Upcoming IEC interviews</h2>
              </div>
              {upcoming.length === 0 ? (
                <div className="empty">
                  <p>No upcoming Tuesday, Thursday, or Friday IEC interviews match these filters.</p>
                </div>
              ) : (
                upcoming.map((group) => (
                  <article key={group.date} className="iec-day-card">
                    <header>
                      <p className="eyebrow">{group.weekday}</p>
                      <h3>
                        {group.weekday} · {group.date}
                      </h3>
                    </header>
                    <ul>
                      {group.rows.map((candidate) => (
                        <li key={candidate.id}>
                          <button type="button" className="iec-upcoming-row" onClick={() => setPanel({ type: "detail", id: candidate.id })}>
                            <strong>
                              {candidate.iecInterviewTime ?? "—"} · {candidateName(candidate)}
                            </strong>
                            <span>
                              {candidate.position} · {OFFICES[candidate.office].short} · {formatUsPhone(candidate.phone)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))
              )}
            </section>

            <section className="iec-groups">
              {visible.length === 0 ? (
                <div className="empty">
                  <h2>{candidates.length === 0 ? "No IEC candidates yet" : "Nothing matches those filters"}</h2>
                  <p>Add a candidate after the Express interview is on the calendar.</p>
                </div>
              ) : (
                grouped.map((group) => (
                  <div key={group.key} className="iec-group">
                    <div className="section-head">
                      <h2>{group.label}</h2>
                      <span>{group.rows.length}</span>
                    </div>
                    <div className="order-grid">
                      {group.rows.map((candidate) => (
                        <CandidateCard
                          key={candidate.id}
                          candidate={candidate}
                          recruiterName={recruiters.find((person) => person.id === candidate.recruiterId)?.name ?? "Recruiter"}
                          onOpen={() => setPanel({ type: "detail", id: candidate.id })}
                        />
                      ))}
                    </div>
                  </div>
                ))
              )}
            </section>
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
          )
        )}
          </>
        )}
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
                        ...emptyForm(panel.pipeline.office, recruiters),
                        firstName: panel.pipeline.firstName,
                        lastName: panel.pipeline.lastName,
                        phone: formatUsPhone(panel.pipeline.phone),
                        email: panel.pipeline.email,
                        notes: panel.pipeline.notes,
                        position: panel.pipeline.positionInterest || "Admissions",
                      }
                    : emptyForm("tempe", recruiters)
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

function IecStats({ candidates, today }: { candidates: IecCandidate[]; today: string }) {
  const weekStart = startOfPhoenixWeek(new Date(`${today}T19:00:00.000Z`));
  const weekEnd = addDays(weekStart, 6);
  const weekDays = [0, 1, 2, 3, 4, 5, 6]
    .map((offset) => addDays(weekStart, offset))
    .filter((day) => {
      const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
      return weekday === 2 || weekday === 4 || weekday === 5;
    });
  const nextDay =
    candidates
      .map((candidate) => candidate.iecInterviewDate)
      .filter((day): day is string => Boolean(day && day >= today))
      .sort()[0] ?? null;
  const nextRows = nextDay ? candidates.filter((candidate) => candidate.iecInterviewDate === nextDay) : [];
  const month = today.slice(0, 7);
  const hires = candidates.filter((candidate) => candidate.outcome === "hired" && (candidate.hiredAt ?? candidate.updatedAt).startsWith(month));

  return (
    <section className="stats iec-stats" data-testid="iec-stats" aria-label="IEC snapshot">
      {weekDays.map((day) => (
        <article key={day} className="stat">
          <strong>{candidates.filter((candidate) => candidate.iecInterviewDate === day && day >= weekStart && day <= weekEnd).length}</strong>
          <span>
            {iecWeekdayName(day)} interviews
          </span>
        </article>
      ))}
      <article className="stat">
        <strong>
          {nextRows.filter((candidate) => candidate.confirmationStatus === "confirmed").length}/
          {nextRows.filter((candidate) => candidate.confirmationStatus !== "confirmed").length}
        </strong>
        <span>Confirmed / unconfirmed{nextDay ? ` · ${nextDay}` : ""}</span>
      </article>
      <article className="stat">
        <strong>{hires.length}</strong>
        <span>Hires this month</span>
      </article>
    </section>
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

function CandidateCard({
  candidate,
  recruiterName,
  onOpen,
}: {
  candidate: IecCandidate;
  recruiterName: string;
  onOpen: () => void;
}) {
  const stage = candidateStage(candidate);
  return (
    <article className="order-card iec-card" data-testid="iec-candidate-card">
      <div className="card-top">
        <div>
          <p className="card-kicker">
            {OFFICES[candidate.office].short} · {recruiterName}
          </p>
          <h3>
            {candidateName(candidate)}
            <IecPriorBadge prior={(candidate as IecCandidate & { prior?: PriorSummary | null }).prior} />
          </h3>
          <p className="card-position">{candidate.position}</p>
        </div>
        <span className={`iec-chip iec-chip-${stage}`}>{IEC_STAGE_LABELS[stage]}</span>
      </div>
      <dl className="meta">
        <div>
          <dt>Mobile</dt>
          <dd>{formatUsPhone(candidate.phone)}</dd>
        </div>
        <div>
          <dt>IEC interview</dt>
          <dd>
            {candidate.iecInterviewDate
              ? `${iecWeekdayName(candidate.iecInterviewDate)} ${candidate.iecInterviewDate} · ${candidate.iecInterviewTime ?? ""}`
              : "Not scheduled"}
          </dd>
        </div>
      </dl>
      {candidate.lastReplyText && (
        <p className="iec-reply">
          {candidate.confirmationStatus === "pending" && !candidate.startConfirmed
            ? `Replied: ${candidate.lastReplyText}`
            : `Last reply: ${candidate.lastReplyText}`}
        </p>
      )}
      <button className="btn btn-primary" type="button" onClick={onOpen}>
        Open candidate
      </button>
    </article>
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
        <label className="field">
          Office
          <select
            value={form.office}
            onChange={(event) => {
              const next = event.target.value as OfficeId;
              const recruiterId =
                recruiters.find((person) => person.office === next)?.id ?? form.recruiterId;
              const recruiterName = recruiters.find((person) => person.id === recruiterId)?.name ?? "";
              setForm((current) => ({
                ...current,
                office: next,
                recruiterId,
                expressContact: recruiterName || current.expressContact,
              }));
            }}
          >
            <option value="tempe">Tempe</option>
            <option value="mesa">Mesa</option>
          </select>
        </label>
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
