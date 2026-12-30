"use client";

import { useMemo, useState } from "react";

import { candidateName, formatUsPhone } from "@/lib/iec";
import {
  confirmedLabel,
  groupInterviewSessions,
  reminderTextsSent,
  resultLabel,
  sessionTitle,
} from "@/lib/iecInterviews";
import type { PriorSummary } from "@/lib/iecPrior";
import type { IecCandidate, IecConfirmationStatus, IecOutcome } from "@/lib/iecTypes";
import type { Recruiter } from "@/lib/types";

import { IecPriorBadge } from "./IecPriorFlag";
import "./iec-interviews.css";
import "./selected-text.css";

export function IecInterviewsTable({
  candidates,
  recruiters,
  today,
  unlocked,
  selectedIds,
  onToggle,
  onToggleClass,
  onOpen,
  onPatch,
}: {
  candidates: Array<IecCandidate & { prior?: PriorSummary | null }>;
  recruiters: Recruiter[];
  today: string;
  unlocked: boolean;
  selectedIds: Set<string>;
  onToggle: (id: string) => void;
  onToggleClass: (ids: string[], selected: boolean) => void;
  onOpen: (id: string) => void;
  onPatch: (id: string, body: Record<string, unknown>) => Promise<void>;
}) {
  const sessions = useMemo(() => groupInterviewSessions(candidates, today, { newestFirst: true }), [candidates, today]);
  const [closed, setClosed] = useState<Record<string, boolean>>({});

  if (candidates.length === 0) {
    return (
      <div className="empty">
        <h2>No interviews match those filters</h2>
        <p>Add a candidate after the Express interview is on the calendar.</p>
      </div>
    );
  }

  return (
    <section className="iec-interviews" data-testid="iec-interviews-table">
      {sessions.map((session) => {
        const collapsed = closed[session.key] ?? false;
        return (
          <article key={session.key} className="iec-session">
            <div className="iec-session-head">
              <button
                className="iec-session-toggle"
                type="button"
                data-testid="iec-session-toggle"
                onClick={() => setClosed((current) => ({ ...current, [session.key]: !collapsed }))}
              >
                {collapsed ? "▸" : "▾"} {sessionTitle(session)}
              </button>
              <label className="iec-select">
                <input
                  type="checkbox"
                  checked={session.rows.length > 0 && session.rows.every((row) => selectedIds.has(row.id))}
                  data-testid="iec-select-all-class"
                  onChange={() => {
                    const ids = session.rows.map((row) => row.id);
                    const allSelected = ids.every((id) => selectedIds.has(id));
                    onToggleClass(ids, !allSelected);
                  }}
                />
                Select all
              </label>
            </div>
            {!collapsed && (
              <div className="iec-table-wrap">
                <table className="iec-table">
                  <thead>
                    <tr>
                      <th>Select</th>
                      <th className="iec-sticky-name">Name</th>
                      <th>Number</th>
                      <th>Interview Date</th>
                      <th>Interview Time</th>
                      <th>Confirmed?</th>
                      <th>Reminder Texts Sent</th>
                      <th>Notes</th>
                      <th>Results</th>
                      <th>Position</th>
                      <th>Recruiter</th>
                    </tr>
                  </thead>
                  <tbody>
                    {session.rows.map((candidate) => {
                      const confirmed = confirmedLabel(candidate.confirmationStatus);
                      const result = resultLabel(candidate.outcome);
                      const reminder = reminderTextsSent(candidate);
                      return (
                        <tr
                          key={candidate.id}
                          data-testid="iec-interview-row"
                          onClick={() => onOpen(candidate.id)}
                        >
                          <td onClick={(event) => event.stopPropagation()}>
                            <label className="iec-select">
                              <input
                                type="checkbox"
                                checked={selectedIds.has(candidate.id)}
                                aria-label={`Select ${candidateName(candidate)}`}
                                data-testid="iec-select-person"
                                onChange={() => onToggle(candidate.id)}
                              />
                            </label>
                          </td>
                          <td className="iec-sticky-name">
                            {candidateName(candidate)}
                            <IecPriorBadge prior={candidate.prior} />
                          </td>
                          <td onClick={(event) => event.stopPropagation()}>
                            <a className="iec-call" href={`tel:${candidate.phone}`} data-testid="iec-call">
                              {formatUsPhone(candidate.phone)}
                            </a>
                          </td>
                          <td>{candidate.iecInterviewDate ?? candidate.expressInterviewDate ?? "—"}</td>
                          <td>{candidate.iecInterviewTime ?? candidate.expressInterviewTime ?? "—"}</td>
                          <td onClick={(event) => event.stopPropagation()}>
                            {unlocked ? (
                              <select
                                aria-label={`Confirmed for ${candidateName(candidate)}`}
                                value={candidate.confirmationStatus}
                                onChange={(event) => {
                                  void onPatch(candidate.id, {
                                    confirmationStatus: event.target.value as IecConfirmationStatus,
                                  });
                                }}
                              >
                                <option value="pending">—</option>
                                <option value="confirmed">Y</option>
                                <option value="declined">N</option>
                              </select>
                            ) : (
                              <span className={`iec-pill iec-pill-${confirmed === "Y" ? "y" : confirmed === "N" ? "n" : "blank"}`}>
                                {confirmed || "—"}
                              </span>
                            )}
                          </td>
                          <td>
                            <span className={`iec-pill iec-pill-${reminder ? "y" : "n"}`}>{reminder ? "Y" : "N"}</span>
                          </td>
                          <td>{candidate.notes || "—"}</td>
                          <td onClick={(event) => event.stopPropagation()}>
                            {unlocked ? (
                              <select
                                aria-label={`Result for ${candidateName(candidate)}`}
                                value={candidate.outcome}
                                onChange={(event) => {
                                  void onPatch(candidate.id, { outcome: event.target.value as IecOutcome });
                                }}
                              >
                                <option value="pending">—</option>
                                <option value="hired">HIRED</option>
                                <option value="not_selected">NOT HIRED</option>
                                <option value="withdrew">Withdrew</option>
                                <option value="no_show">NCNS</option>
                              </select>
                            ) : (
                              <span
                                className={`iec-pill ${
                                  result === "HIRED"
                                    ? "iec-pill-hired"
                                    : result === "NOT HIRED"
                                      ? "iec-pill-not-hired"
                                      : result === "Withdrew"
                                        ? "iec-pill-withdrew"
                                        : result === "NCNS"
                                          ? "iec-pill-ncns"
                                          : "iec-pill-blank"
                                }`}
                              >
                                {result || "—"}
                              </span>
                            )}
                          </td>
                          <td>{candidate.position}</td>
                          <td>{recruiters.find((person) => person.id === candidate.recruiterId)?.name ?? "Recruiter"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
