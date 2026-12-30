"use client";

import { useEffect, useState } from "react";

import { ClientLogo } from "./ClientLogo";
import { OrderBrief } from "./OrderBrief";
import { spotsLeft } from "@/lib/filters";
import { OFFICES } from "@/lib/offices";
import { calendarDaysBetween, formatPrettyDate, isAging } from "@/lib/time";
import type { Order } from "@/lib/types";

type CardProps = {
  order: Order;
  recruiterName: string;
  credit?: string;
  today: string | null;
  readOnly: boolean;
  exiting?: boolean;
  pending?: boolean;
  targeted?: boolean;
  matchCount?: number;
  onFill: () => void;
  onUndo: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onCompetitor: () => void;
  onMatches?: () => void;
};

export function OrderCard({
  order,
  recruiterName,
  credit = "",
  today,
  readOnly,
  exiting = false,
  pending = false,
  targeted = false,
  matchCount = 0,
  onFill,
  onUndo,
  onEdit,
  onDelete,
  onCompetitor,
  onMatches,
}: CardProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmCompetitor, setConfirmCompetitor] = useState(false);
  const [expanded, setExpanded] = useState(targeted);
  const aging = today ? isAging(order.dateOpened, today, order.dateFilled, order.competitorFilledAt) : false;
  const days = today ? calendarDaysBetween(order.dateOpened, today) : 0;
  const left = spotsLeft(order);
  const pct = order.openings === 0 ? 0 : Math.min(100, Math.round((order.filled / order.openings) * 100));

  useEffect(() => {
    if (targeted) setExpanded(true);
  }, [targeted]);

  return (
    <article
      id={`order-${order.id}`}
      className={`order-card${aging ? " is-aging" : ""}${order.example ? " is-example" : ""}${exiting ? " is-exiting" : ""}${targeted ? " is-targeted" : ""}${expanded ? " is-expanded" : ""}`}
      data-testid="order-card"
      data-office={order.office}
      data-example={order.example ? "true" : "false"}
    >
      <div className="card-top">
        <div className="card-identity">
          <ClientLogo client={order.client} logo={order.logo} size={40} />
          <div>
            <p className="card-kicker">{OFFICES[order.office].name}</p>
            <h3>{order.client}</h3>
            <p className="card-position">{order.position}</p>
          </div>
        </div>
        <div className="card-badges">
          {order.example && <span className="pill pill-example">Example</span>}
          {aging && <span className="pill pill-aging">Aging · {days} days</span>}
        </div>
      </div>
      <div className="card-summary">
        <p className="card-left">
          <strong>{left}</strong>
          <span>{left === 1 ? "spot left" : "spots left"}</span>
        </p>
        <p className="progress-label">
          {order.filled} of {order.openings} filled
        </p>
      </div>
      <div className="progress" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </div>
      {credit && (
        <p className="credit-line" data-testid="placement-credit">
          {credit}
        </p>
      )}
      {!readOnly && !exiting && order.filled < order.openings && !confirmCompetitor && (
        <button className="btn btn-fill" type="button" data-testid="fill-button" disabled={pending} onClick={onFill}>
          +1 Filled
        </button>
      )}
      {!readOnly && !exiting && (
        <button
          className="btn btn-matches"
          type="button"
          data-testid="matches-button"
          disabled={pending}
          onClick={onMatches}
        >
          Matches ({matchCount})
        </button>
      )}
      {!readOnly && !exiting && <OrderBrief order={order} />}
      <button
        className="btn btn-ghost card-expand"
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        {expanded ? "Hide details" : "Details"}
      </button>
      {expanded && (
        <div className="card-details">
          <dl className="meta">
            <div>
              <dt>Pay</dt>
              <dd>{order.payRate}</dd>
            </div>
            <div>
              <dt>Shift</dt>
              <dd>{order.shift}</dd>
            </div>
            <div>
              <dt>Opened by</dt>
              <dd>{recruiterName}</dd>
            </div>
            <div>
              <dt>Opened</dt>
              <dd>{formatPrettyDate(order.dateOpened)}</dd>
            </div>
          </dl>
          {order.notes && (
            <p className="order-notes" title={order.notes}>
              {order.notes}
            </p>
          )}
          {!readOnly && (
            <div className="card-actions">
              {confirmCompetitor ? (
                <div className="competitor-confirm" role="group" aria-label="Confirm competitor filled" data-testid="competitor-confirm">
                  <p>
                    <strong>Competitor filled?</strong>
                    This order leaves the board. It is not a win: no confetti, and the openings still empty get no credit.
                    Placements already made keep their credit.
                  </p>
                  <div className="card-secondary">
                    <button
                      className="btn btn-competitor"
                      type="button"
                      data-testid="competitor-confirm-button"
                      disabled={pending}
                      onClick={onCompetitor}
                    >
                      Yes, competitor filled
                    </button>
                    <button className="btn btn-ghost" type="button" disabled={pending} onClick={() => setConfirmCompetitor(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="card-secondary">
                    {order.filled > 0 && (
                      <button className="btn btn-ghost" type="button" data-testid="undo-button" disabled={pending} onClick={onUndo}>
                        Undo
                      </button>
                    )}
                    <button className="btn btn-ghost" type="button" disabled={pending} onClick={onEdit}>
                      Edit
                    </button>
                    {confirmDelete ? (
                      <>
                        <button className="btn btn-danger" type="button" disabled={pending} onClick={onDelete}>
                          Delete
                        </button>
                        <button className="btn btn-ghost" type="button" onClick={() => setConfirmDelete(false)}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button className="btn btn-ghost" type="button" onClick={() => setConfirmDelete(true)}>
                        Delete
                      </button>
                    )}
                  </div>
                  {!exiting && !order.dateFilled && !order.competitorFilledAt && (
                    <button
                      className="btn btn-competitor"
                      type="button"
                      data-testid="competitor-button"
                      disabled={pending}
                      onClick={() => setConfirmCompetitor(true)}
                    >
                      Competitor filled
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export function CompactOrder({
  order,
  recruiterName,
  credit = "",
  today,
}: {
  order: Order;
  recruiterName: string;
  credit?: string;
  today: string | null;
}) {
  const aging = today ? isAging(order.dateOpened, today, order.dateFilled, order.competitorFilledAt) : false;
  const days = today ? calendarDaysBetween(order.dateOpened, today) : 0;
  const left = spotsLeft(order);
  const pct = order.openings === 0 ? 0 : Math.min(100, Math.round((order.filled / order.openings) * 100));
  return (
    <article className={`compact-card${aging ? " is-aging" : ""}${order.example ? " is-example" : ""}`} data-testid="battle-order">
      <div className="compact-top">
        <div className="compact-identity">
          <ClientLogo client={order.client} logo={order.logo} size={40} />
          <h3>{order.client}</h3>
        </div>
        {order.example && <span className="pill pill-example">Example</span>}
        {aging && <span className="pill pill-aging">Aging · {days}d</span>}
      </div>
      <p className="compact-position">{order.position}</p>
      <p className="compact-meta">
        {order.payRate} · {order.shift}
      </p>
      <div className="progress" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="compact-foot">
        <strong>{left} left</strong> · {order.filled}/{order.openings} · {recruiterName}
      </p>
      {credit && <p className="credit-line">{credit}</p>}
    </article>
  );
}
