"use client";

import { candidateName, formatUsPhone } from "@/lib/iec";
import { classHeaderCounts, classHeaderTitle, classPersonStatus, groupUpcomingClasses } from "@/lib/iecInterviews";
import type { PriorSummary } from "@/lib/iecPrior";
import type { IecCandidate, IecConfirmationStatus, IecOutcome } from "@/lib/iecTypes";

import { IecPriorBadge } from "./IecPriorFlag";
import { PersonSelect, SelectAllHeader } from "./PersonSelect";
import "./bulk-text.css";
import "./iec-interviews.css";

export function IecClassBoard({
  candidates,
  today,
  unlocked,
  selectedIds,
  onToggle,
  onToggleClass,
  onOpen,
  onPatch,
}: {
  candidates: Array<IecCandidate & { prior?: PriorSummary | null }>;
  today: string;
  unlocked: boolean;
  selectedIds: Set<string>;
  onToggle: (id: string, checked: boolean) => void;
  onToggleClass: (ids: string[], selected: boolean) => void;
  onOpen: (id: string) => void;
  onPatch: (id: string, body: Record<string, unknown>) => Promise<void>;
}) {
  const sessions = groupUpcomingClasses(candidates, today);

  if (sessions.length === 0) {
    return (
      <div className="empty" data-testid="iec-classes-empty">
        <h2>No upcoming IEC classes</h2>
        <p>Today and later class times show up here. Past interviews are in History.</p>
      </div>
    );
  }

  return (
    <section className="iec-classes" data-testid="iec-upcoming-classes">
      {sessions.map((session) => {
        const ids = session.rows.map((row) => row.id);
        return (
          <article key={session.key} className="iec-class-card" data-testid="iec-class-card">
            <header className="iec-class-head">
              <div>
                <p className="eyebrow">{session.date === today ? "Today" : "Coming up"}</p>
                <h2>{classHeaderTitle(session)}</h2>
              </div>
              <div>
                <p className="iec-class-counts" data-testid="iec-class-counts">
                  {classHeaderCounts(session)}
                </p>
                <SelectAllHeader
                  visibleIds={ids}
                  selectedIds={selectedIds}
                  onToggle={(selectAll) => onToggleClass(ids, selectAll)}
                />
              </div>
            </header>
            <ul className="iec-class-people">
              {session.rows.map((candidate) => {
                const status = classPersonStatus(candidate);
                return (
                  <li key={candidate.id} className="iec-class-person" data-testid="iec-class-person">
                    <span onClick={(event) => event.stopPropagation()}>
                      <PersonSelect
                        id={candidate.id}
                        name={candidateName(candidate)}
                        checked={selectedIds.has(candidate.id)}
                        onChange={(checked) => onToggle(candidate.id, checked)}
                      />
                    </span>
                    <button type="button" className="iec-class-person-main" onClick={() => onOpen(candidate.id)}>
                      <strong>
                        {candidateName(candidate)}
                        <IecPriorBadge prior={candidate.prior} />
                      </strong>
                      <span className={`iec-pill ${status === "Hired" || status === "Confirmed" ? "iec-pill-y" : "iec-pill-n"}`}>
                        {status}
                      </span>
                    </button>
                    <a
                      className="iec-call"
                      href={`tel:${candidate.phone}`}
                      data-testid="iec-call"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {formatUsPhone(candidate.phone)}
                    </a>
                    {unlocked && (
                      <div className="iec-class-actions" onClick={(event) => event.stopPropagation()}>
                        <label>
                          Confirmed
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
                        </label>
                        <label>
                          Result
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
                        </label>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </article>
        );
      })}
    </section>
  );
}
