"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { placementBreakdown } from "@/lib/credit";
import { matchesFilters, sortOrders, spotsLeft, type SortKey } from "@/lib/filters";
import { OFFICES } from "@/lib/offices";
import { formatRate, plural, scoreBoard } from "@/lib/scoring";
import { isLostOrder, isOpenOrder } from "@/lib/status";
import { formatPhoenixISODate } from "@/lib/time";
import type { OfficeId, Order } from "@/lib/types";

import { useBoard } from "./BoardProvider";
import { Filters } from "./Filters";
import { LostView } from "./LostView";
import { MatchesPanel } from "./MatchesPanel";
import { OfficeBackdrop, PhotoCredit } from "./OfficeBackdrop";
import { OfficeSheet } from "./OfficeSheet";
import { OpenOrdersDrawer } from "./OpenOrdersDrawer";
import { OrderCard } from "./OrderCard";
import { SavedJobs } from "./SavedJobs";
import { SiteHeader } from "./SiteHeader";

type PanelId = "orders" | "saved" | "lost";

const PANEL_IDS: PanelId[] = ["orders", "saved", "lost"];

function panelStorageKey(office: OfficeId) {
  return `express-office-panel:${office}`;
}

function readStoredPanel(office: OfficeId): PanelId | null {
  try {
    const value = window.sessionStorage.getItem(panelStorageKey(office));
    return PANEL_IDS.includes(value as PanelId) ? (value as PanelId) : null;
  } catch {
    return null;
  }
}

export function OfficeBoard({ office }: { office: OfficeId }) {
  const board = useBoard();
  const {
    state,
    now,
    unlocked,
    openOrder,
    openRecruiters,
    openPlace,
    openUnlock,
    undoFill,
    markCompetitorFilled,
    undoCompetitorFilled,
    deleteOrder,
    addExample,
    reopenOrder,
    pendingId,
    loadError,
    loading,
    online,
  } = board;
  const [recruiterId, setRecruiterId] = useState("all");
  const [shift, setShift] = useState("all");
  const [sort, setSort] = useState<SortKey>("oldest");
  const [ghosts, setGhosts] = useState<Order[]>([]);
  const [focus, setFocus] = useState<{ id: string; tick: number } | null>(null);
  const [panel, setPanel] = useState<PanelId | null>(null);
  const [matchCounts, setMatchCounts] = useState<Record<string, number>>({});
  const [matchOrder, setMatchOrder] = useState<Order | null>(null);
  const prevIds = useRef<string[] | null>(null);

  const today = now ? formatPhoenixISODate(now) : null;
  const info = OFFICES[office];

  const active = useMemo(() => {
    if (!state) return [];
    return state.orders.filter((order) => isOpenOrder(order) && order.office === office);
  }, [state, office]);

  const openHere = active;

  const filtered = useMemo(() => {
    const matching = active.filter((order) => matchesFilters(order, { recruiterId, shift }));
    const focused = focus ? active.find((order) => order.id === focus.id && !matching.some((item) => item.id === order.id)) : undefined;
    return sortOrders(focused ? [...matching, focused] : matching, sort);
  }, [active, recruiterId, shift, sort, focus]);

  const filteredKey = filtered.map((order) => order.id).join("|");
  const ordersRef = useRef<Order[]>([]);
  ordersRef.current = state?.orders ?? [];
  const filteredRef = useRef<Order[]>([]);
  filteredRef.current = filtered;

  const rememberPanel = useCallback(
    (next: PanelId | null) => {
      setPanel(next);
      try {
        if (next) window.sessionStorage.setItem(panelStorageKey(office), next);
        else window.sessionStorage.setItem(panelStorageKey(office), "hero");
      } catch {
        // Session storage can be blocked; the panel still opens for this visit.
      }
    },
    [office],
  );

  useEffect(() => {
    const ids = filteredRef.current.map((order) => order.id);
    if (prevIds.current) {
      const removed = prevIds.current.filter((id) => !ids.includes(id));
      const completed = removed
        .map((id) => ordersRef.current.find((order) => order.id === id))
        .filter((order): order is Order => Boolean(order && (order.dateFilled || order.competitorFilledAt)));
      if (completed.length > 0) {
        const fresh = completed;
        setGhosts((current) => [...current.filter((order) => !fresh.some((item) => item.id === order.id)), ...fresh]);
        const gone = new Set(fresh.map((order) => order.id));
        window.setTimeout(() => {
          setGhosts((current) => current.filter((order) => !gone.has(order.id)));
        }, 800);
      }
    }
    prevIds.current = ids;
  }, [filteredKey]);

  useEffect(() => {
    if (!unlocked) {
      setMatchCounts({});
      return;
    }
    let cancelled = false;
    async function pullCounts() {
      try {
        const response = await fetch("/api/matches/counts", { cache: "no-store" });
        const body = (await response.json().catch(() => ({}))) as { counts?: Record<string, number> };
        if (!cancelled && response.ok && body.counts) setMatchCounts(body.counts);
      } catch {
        /* Counts stay as they were until the next check. */
      }
    }
    void pullCounts();
    const timer = window.setInterval(() => void pullCounts(), 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [unlocked]);

  useEffect(() => {
    if (!unlocked) setMatchOrder(null);
  }, [unlocked]);

  useEffect(() => {
    setMatchOrder(null);
  }, [office]);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("focus");
    if (id) {
      rememberPanel("orders");
      setFocus({ id, tick: Date.now() });
      const url = new URL(window.location.href);
      url.searchParams.delete("focus");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      return;
    }
    setPanel(readStoredPanel(office));
  }, [office, rememberPanel]);

  useEffect(() => {
    if (!focus || panel !== "orders") return;
    const node = document.getElementById(`order-${focus.id}`);
    if (!node) return;
    node.scrollIntoView({ behavior: "smooth", block: "center" });
    const timer = window.setTimeout(() => {
      setFocus((current) => (current?.tick === focus.tick ? null : current));
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [focus, filteredKey, panel]);

  function jumpTo(order: Order) {
    if (order.office !== office) return;
    if (!matchesFilters(order, { recruiterId, shift })) {
      setRecruiterId("all");
      setShift("all");
    }
    rememberPanel("orders");
    setFocus({ id: order.id, tick: Date.now() });
  }

  async function reopen(order: Order) {
    const id = await reopenOrder(order.id);
    if (!id) return;
    if (!matchesFilters(order, { recruiterId, shift })) {
      setRecruiterId("all");
      setShift("all");
    }
    rememberPanel("orders");
    setFocus({ id, tick: Date.now() });
  }

  const shifts = useMemo(() => {
    return Array.from(new Set(active.map((order) => order.shift).filter(Boolean))).sort();
  }, [active]);

  const scores = state && now ? scoreBoard(state, now) : null;
  const mine = scores ? scores[office] : null;
  const spots = active.reduce((sum, order) => sum + spotsLeft(order), 0);
  const lostCount = state ? state.orders.filter((order) => order.office === office && isLostOrder(order)).length : 0;
  const agingCount = today ? active.filter((order) => today && order.dateOpened <= addDaysSafe(today, -14)).length : 0;

  const nameFor = (id: string) => state?.recruiters.find((person) => person.id === id)?.name ?? "Unassigned";
  const visible = [
    ...filtered,
    ...ghosts.filter((order) => !filtered.some((item) => item.id === order.id)),
  ];
  const hasExample = state?.orders.some((order) => order.example) ?? false;
  const savedCount = state
    ? state.orders.filter((order) => order.office === office && (order.dateFilled || order.competitorFilledAt)).length
    : 0;

  return (
    <div className={`page page-office page-${office}`}>
      <OfficeBackdrop office={office} />
      <SiteHeader active={office} />
      <main id="content" className="office-hero">
        {!online && state && <p className="banner">Reconnecting… the last orders are still on screen.</p>}
        {loading && !state ? (
          <p className="hero-status">Loading the board…</p>
        ) : !state ? (
          <div className="hero-status">
            <h2>The board can&apos;t load</h2>
            <p>{loadError}</p>
          </div>
        ) : (
          <>
            <p className="eyebrow">Express Employment Professionals</p>
            <h1>{info.name}</h1>
            <p className="hero-city">{info.city}</p>
            {mine && (
              <p className="rival-line">
                This month: <strong>{mine.monthHeads}</strong> heads · {plural(mine.monthOrders, "order")} filled · {formatRate(mine.monthFillRate)} fill rate.
              </p>
            )}
            <section className="hero-chips" aria-label="Office snapshot">
              <article className="hero-chip">
                <strong>{active.length}</strong>
                <span>Open orders</span>
              </article>
              <article className="hero-chip">
                <strong>{spots}</strong>
                <span>Spots left</span>
              </article>
              <article className="hero-chip">
                <strong>{mine ? mine.monthOrders : "—"}</strong>
                <span>Filled this month</span>
              </article>
              {agingCount > 0 && (
                <article className="hero-chip is-aging">
                  <strong>{agingCount}</strong>
                  <span>Aging 14+ days</span>
                </article>
              )}
              <button
                className={`hero-chip${lostCount > 0 ? " has-lost" : ""}`}
                type="button"
                data-testid="competitor-count"
                onClick={() => rememberPanel("lost")}
              >
                <strong>{lostCount}</strong>
                <span>Competitor filled</span>
              </button>
            </section>
            <div className="hero-tiles">
              <button className="hero-tile" type="button" data-testid="open-orders-tab" onClick={() => rememberPanel("orders")}>
                <strong>Open orders</strong>
                <span>{active.length} on this desk</span>
              </button>
              <button className="hero-tile" type="button" onClick={() => rememberPanel("saved")}>
                <strong>Filled and saved jobs</strong>
                <span>{savedCount} saved</span>
              </button>
              <button className="hero-tile" type="button" onClick={() => rememberPanel("lost")}>
                <strong>Lost</strong>
                <span>Competitor filled report</span>
              </button>
              <Link className="hero-tile" href={`/${office}/zip`} data-testid="zip-tab-link">
                <strong>ZipRecruiter</strong>
                <span>{info.short} applicants</span>
              </Link>
              <Link className="hero-tile" href={`/${office}/interviews`} data-testid="phone-interviews-link">
                <strong>Phone interviews</strong>
                <span>{info.short} scheduler</span>
              </Link>
              {office === "mesa" && (
                <Link className="hero-tile" href="/iec">
                  <strong>IEC</strong>
                  <span>Interview tracker</span>
                </Link>
              )}
              <Link className="hero-tile" href="/battle">
                <strong>Battle TV</strong>
                <span>{info.short} scoreboard</span>
              </Link>
            </div>
            <div className="hero-actions">
              {unlocked ? (
                <>
                  <button className="btn btn-ghost" type="button" onClick={openRecruiters}>
                    Recruiters
                  </button>
                  {!hasExample && (
                    <button className="btn btn-ghost" type="button" onClick={() => void addExample()}>
                      Add example order
                    </button>
                  )}
                  <button className="btn btn-primary" type="button" data-testid="add-order" onClick={() => openOrder(null, office)} disabled={!state}>
                    + Add order
                  </button>
                </>
              ) : (
                <button className="btn btn-primary" type="button" onClick={openUnlock}>
                  Unlock to edit
                </button>
              )}
            </div>
          </>
        )}
        <PhotoCredit office={office} />
      </main>

      <OfficeSheet
        open={panel === "orders"}
        title="Open orders"
        eyebrow={info.name}
        onClose={() => rememberPanel(null)}
        wide
      >
        {state && (
          <OpenOrdersDrawer orders={openHere} currentOffice={office} onSelect={jumpTo} />
        )}
        {state && (
          <Filters
            office={office}
            recruiterId={recruiterId}
            shift={shift}
            sort={sort}
            recruiters={state.recruiters.filter((person) => person.office === office)}
            shifts={shifts}
            onOffice={() => undefined}
            onRecruiter={setRecruiterId}
            onShift={setShift}
            onSort={setSort}
          />
        )}
        {loading && !state ? (
          <div className="empty">
            <h2>Loading the board…</h2>
          </div>
        ) : !state ? (
          <div className="empty">
            <h2>The board can&apos;t load</h2>
            <p>{loadError}</p>
          </div>
        ) : visible.length === 0 ? (
          <div className="empty">
            <p className="eyebrow">{info.name}</p>
            <h2>{active.length === 0 ? "No open orders" : "Nothing matches those filters"}</h2>
            <p>
              {active.length === 0
                ? "When a client calls, add the order. It shows up on this office's board and Battle TV."
                : "Clear a recruiter or shift filter to see the rest of the desk."}
            </p>
            {active.length === 0 &&
              (unlocked ? (
                <button className="btn btn-primary" type="button" onClick={() => openOrder(null, office)}>
                  Add an order
                </button>
              ) : (
                <button className="btn btn-primary" type="button" onClick={openUnlock}>
                  Unlock to add orders
                </button>
              ))}
          </div>
        ) : (
          <div className="order-grid">
            {visible.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                recruiterName={nameFor(order.recruiterId)}
                credit={state ? placementBreakdown(state, order.id) : ""}
                today={today}
                readOnly={!unlocked}
                exiting={ghosts.some((ghost) => ghost.id === order.id)}
                pending={pendingId === order.id}
                targeted={focus?.id === order.id}
                matchCount={matchCounts[order.id] ?? 0}
                onFill={() => openPlace(order)}
                onUndo={() => void undoFill(order.id)}
                onEdit={() => openOrder(order, order.office)}
                onDelete={() => void deleteOrder(order.id)}
                onCompetitor={() => void markCompetitorFilled(order.id)}
                onMatches={() => {
                  if (!unlocked || order.office !== office) return;
                  setMatchOrder(order);
                }}
              />
            ))}
          </div>
        )}
      </OfficeSheet>

      <OfficeSheet
        open={panel === "saved"}
        title="Filled and saved jobs"
        eyebrow={info.name}
        onClose={() => rememberPanel(null)}
        wide
      >
        {state && (
          <SavedJobs
            orders={state.orders}
            office={office}
            recruiterName={nameFor}
            unlocked={unlocked}
            pendingId={pendingId}
            onReopen={(order) => void reopen(order)}
            onUndoCompetitor={(order) => void undoCompetitorFilled(order.id)}
            onUnlock={openUnlock}
          />
        )}
      </OfficeSheet>

      <OfficeSheet
        open={panel === "lost"}
        title="Lost orders"
        eyebrow="Competitor filled"
        onClose={() => rememberPanel(null)}
        wide
      >
        <LostView embedded office={office} />
      </OfficeSheet>
      {matchOrder && unlocked && matchOrder.office === office && (
        <MatchesPanel order={matchOrder} office={office} open onClose={() => setMatchOrder(null)} />
      )}
    </div>
  );
}

function addDaysSafe(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}
