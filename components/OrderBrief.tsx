"use client";

import { useEffect, useId, useState } from "react";

import type { OrderBriefView } from "@/lib/orderBrief";
import type { Order } from "@/lib/types";

const PASSCODE_KEY = "express-orders-passcode";

type Props = {
  order: Order;
};

function passcode(): string {
  return window.localStorage.getItem(PASSCODE_KEY) ?? "";
}

export function OrderBrief({ order }: Props) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [brief, setBrief] = useState<OrderBriefView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setOpen(false);
    setBrief(null);
    setError("");
    setLoading(false);
  }, [order.id, order.office, order.position, order.client]);

  async function load(refresh: boolean) {
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ office: order.office });
      const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}/brief?${query.toString()}`, {
        method: refresh ? "POST" : "GET",
        headers: { "x-team-passcode": passcode() },
        cache: "no-store",
      });
      const body = (await response.json().catch(() => ({}))) as OrderBriefView & { error?: string };
      if (!response.ok) throw new Error(body.error || "The order brief didn't load.");
      if (body.office !== order.office || body.orderId !== order.id) {
        throw new Error("That order brief belongs to the other office.");
      }
      setBrief(body);
    } catch (reason) {
      setBrief(null);
      setError(reason instanceof Error ? reason.message : "The order brief didn't load.");
    } finally {
      setLoading(false);
    }
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !brief && !loading) void load(false);
  }

  return (
    <div className={`order-brief${open ? " is-open" : ""}`} data-testid="order-brief">
      <button
        className="btn btn-ghost order-brief-toggle"
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        data-testid="order-brief-toggle"
        onClick={toggle}
      >
        <span>About this order</span>
        <span className="order-brief-chevron" aria-hidden="true">
          {open ? "▴" : "▾"}
        </span>
      </button>
      <div className="order-brief-panel" id={panelId} aria-hidden={!open}>
        <div className="order-brief-inner">
          {loading && (
            <div className="order-brief-skeleton" data-testid="order-brief-loading" aria-live="polite" aria-busy="true">
              <span />
              <span />
              <span />
              <span className="is-short" />
              <span />
              <span />
            </div>
          )}
          {!loading && error && (
            <div className="order-brief-error" data-testid="order-brief-error">
              <p>{error}</p>
              <button className="btn btn-ghost" type="button" onClick={() => void load(false)}>
                Try again
              </button>
            </div>
          )}
          {!loading && brief && (
            <div className="order-brief-body" data-testid="order-brief-body">
              <section>
                <h4>About the company</h4>
                <p>{brief.companySummary}</p>
                <a href={brief.websiteUrl} target="_blank" rel="noreferrer noopener">
                  {brief.websiteLabel}
                </a>
              </section>
              <section>
                <h4>Ideal candidate</h4>
                <ul>
                  {brief.idealCandidate.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>
              <section className="order-brief-playbook" data-testid="order-brief-playbook">
                <h4>Recruiter playbook</h4>
                <details open>
                  <summary>Phone screen</summary>
                  <ul>
                    {brief.playbook.screeningQuestions.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </details>
                <details>
                  <summary>Deal-breakers</summary>
                  <ul>
                    {brief.playbook.dealBreakers.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </details>
                <details>
                  <summary>Where to find candidates</summary>
                  <ul>
                    {brief.playbook.sourcing.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </details>
                <p className="order-brief-pitch">
                  <strong>Pitch:</strong> {brief.playbook.pitch}
                </p>
              </section>
              <button
                className="btn btn-ghost order-brief-refresh"
                type="button"
                data-testid="order-brief-refresh"
                onClick={() => void load(true)}
              >
                Refresh
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
