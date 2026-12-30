"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { OFFICES } from "@/lib/offices";
import { formatPrettyDate } from "@/lib/time";
import type { OfficeId } from "@/lib/types";
import {
  STATUS_LABELS,
  type OfficeScheduleConfig,
  type OpenSlot,
  type PhoneBookingView,
} from "@/lib/scheduleTypes";

import { useBoard } from "./BoardProvider";
import { OfficeBackdrop, PhotoCredit } from "./OfficeBackdrop";
import { useOffice } from "./OfficeProvider";
import { SiteHeader } from "./SiteHeader";
import "./phone-interviews.css";

const PASSCODE_KEY = "express-orders-passcode";
const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

async function scheduleFetch(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("Content-Type", "application/json");
  const passcode = typeof window === "undefined" ? "" : window.localStorage.getItem(PASSCODE_KEY) ?? "";
  if (passcode) headers.set("x-team-passcode", passcode);
  const response = await fetch(path, { ...init, headers, cache: "no-store" });
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    bookings?: PhoneBookingView[];
    config?: OfficeScheduleConfig;
    slots?: OpenSlot[];
    booking?: PhoneBookingView;
  };
  if (!response.ok) throw new Error(body.error || "That didn't save. Try again.");
  return body;
}

function statusClass(status: PhoneBookingView["status"]) {
  if (status === "completed" || status === "moved_to_in_person") return "phone-status is-done";
  if (status === "no_answer" || status === "not_a_fit") return "phone-status is-miss";
  return "phone-status";
}

export function PhoneInterviewsView({ office }: { office: OfficeId }) {
  const router = useRouter();
  const { office: selectedOffice } = useOffice();
  const { unlocked, openUnlock } = useBoard();
  const info = OFFICES[office];
  const [range, setRange] = useState<"today" | "week">("today");
  const [bookings, setBookings] = useState<PhoneBookingView[]>([]);
  const [config, setConfig] = useState<OfficeScheduleConfig | null>(null);
  const [error, setError] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draft, setDraft] = useState<OfficeScheduleConfig | null>(null);
  const [blackout, setBlackout] = useState("");
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [slots, setSlots] = useState<OpenSlot[]>([]);

  useEffect(() => {
    if (selectedOffice !== office) router.replace(`/${selectedOffice}/interviews`);
  }, [office, router, selectedOffice]);

  const pull = useCallback(async () => {
    if (!unlocked) {
      setBookings([]);
      return;
    }
    try {
      const body = await scheduleFetch(`/api/schedule?office=${office}&range=${range}`);
      setBookings(body.bookings ?? []);
      setConfig(body.config ?? null);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Phone interviews didn't load.");
    }
  }, [unlocked, office, range]);

  useEffect(() => {
    void pull();
    if (!unlocked) return;
    const timer = window.setInterval(() => void pull(), 4000);
    return () => window.clearInterval(timer);
  }, [pull, unlocked]);

  const grouped = useMemo(() => {
    const days = new Map<string, PhoneBookingView[]>();
    for (const booking of bookings) {
      const day = booking.slotStart.slice(0, 10);
      const phoenixDay = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Phoenix",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(booking.slotStart));
      const key = phoenixDay || day;
      days.set(key, [...(days.get(key) ?? []), booking]);
    }
    return [...days.entries()];
  }, [bookings]);

  async function copyPhone(phone: string, label: string) {
    try {
      await navigator.clipboard.writeText(label);
      setCopied(phone);
      window.setTimeout(() => setCopied(""), 1500);
    } catch {
      setCopied("");
    }
  }

  async function act(id: string, action: string) {
    setPendingId(id);
    try {
      await scheduleFetch(`/api/schedule/bookings/${id}`, {
        method: "POST",
        body: JSON.stringify({ office, action }),
      });
      await pull();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That didn't save.");
    } finally {
      setPendingId(null);
    }
  }

  async function openReschedule(id: string) {
    setRescheduleId(id);
    try {
      const body = await scheduleFetch(`/api/schedule/slots?office=${office}&days=7`);
      setSlots(body.slots ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Open slots didn't load.");
    }
  }

  async function moveToSlot(slotStart: string) {
    if (!rescheduleId) return;
    setPendingId(rescheduleId);
    try {
      await scheduleFetch("/api/schedule/reschedule", {
        method: "POST",
        body: JSON.stringify({ office, bookingId: rescheduleId, nextSlotStart: slotStart }),
      });
      setRescheduleId(null);
      await pull();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That didn't save.");
    } finally {
      setPendingId(null);
    }
  }

  async function saveSettings() {
    if (!draft) return;
    try {
      const body = await scheduleFetch("/api/schedule/config", {
        method: "PUT",
        body: JSON.stringify({ office, ...draft }),
      });
      setConfig(body.config ?? draft);
      setSettingsOpen(false);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Settings didn't save.");
    }
  }

  return (
    <div className={`page page-office page-${office}`}>
      <OfficeBackdrop office={office} />
      <SiteHeader active="interviews" />
      <main id="content" className="wrap board-main office-surface" data-testid="phone-interviews">
        <div className="page-intro">
          <div>
            <p className="eyebrow">{info.name}</p>
            <h1>Phone interviews</h1>
            <p className="lede">
              {info.short} phone screens stay on this desk. Terry books the slots. This page never sends a text.
            </p>
          </div>
        </div>

        {!unlocked ? (
          <div className="phone-locked" data-testid="phone-locked">
            <h2>Unlock to see phone interviews</h2>
            <p>Enter the team passcode to open {info.short} bookings and scheduler settings.</p>
            <button className="btn btn-primary" type="button" onClick={openUnlock}>
              Unlock
            </button>
          </div>
        ) : (
          <section className="phone-panel">
            <div className="phone-toolbar">
              <div className="phone-range" role="tablist" aria-label="Interview range">
                <button
                  className={`btn btn-ghost${range === "today" ? " is-active" : ""}`}
                  type="button"
                  data-testid="phone-range-today"
                  onClick={() => setRange("today")}
                >
                  Today
                </button>
                <button
                  className={`btn btn-ghost${range === "week" ? " is-active" : ""}`}
                  type="button"
                  data-testid="phone-range-week"
                  onClick={() => setRange("week")}
                >
                  This week
                </button>
              </div>
              <button
                className="btn btn-ghost"
                type="button"
                data-testid="phone-settings-open"
                onClick={() => {
                  setDraft(
                    config ?? {
                      availableDays: [1, 2, 3, 4, 5],
                      startTime: "09:00",
                      endTime: "16:00",
                      slotMinutes: 15,
                      maxBookingsPerSlot: 1,
                      blackoutDates: [],
                    },
                  );
                  setBlackout("");
                  setSettingsOpen(true);
                }}
              >
                Scheduler settings
              </button>
            </div>
            {error && <p className="form-error">{error}</p>}
            {settingsOpen && draft && (
              <form
                className="phone-settings"
                data-testid="phone-settings"
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveSettings();
                }}
              >
                <h2>Scheduler settings</h2>
                <p className="phone-meta">Times are America/Phoenix. Offices never share calendars.</p>
                <div className="phone-days">
                  {DAY_LABELS.map((label, index) => (
                    <label key={label}>
                      <input
                        type="checkbox"
                        checked={draft.availableDays.includes(index)}
                        onChange={(event) => {
                          const next = event.target.checked
                            ? [...draft.availableDays, index]
                            : draft.availableDays.filter((day) => day !== index);
                          setDraft({ ...draft, availableDays: next });
                        }}
                      />
                      {label}
                    </label>
                  ))}
                </div>
                <div className="phone-settings-grid">
                  <label className="field">
                    Start
                    <input
                      type="time"
                      value={draft.startTime}
                      onChange={(event) => setDraft({ ...draft, startTime: event.target.value })}
                    />
                  </label>
                  <label className="field">
                    End
                    <input
                      type="time"
                      value={draft.endTime}
                      onChange={(event) => setDraft({ ...draft, endTime: event.target.value })}
                    />
                  </label>
                  <label className="field">
                    Slot length (minutes)
                    <input
                      type="number"
                      min={5}
                      max={120}
                      value={draft.slotMinutes}
                      onChange={(event) => setDraft({ ...draft, slotMinutes: Number(event.target.value) })}
                    />
                  </label>
                  <label className="field">
                    Max bookings per slot
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={draft.maxBookingsPerSlot}
                      onChange={(event) => setDraft({ ...draft, maxBookingsPerSlot: Number(event.target.value) })}
                    />
                  </label>
                </div>
                <label className="field">
                  Blackout dates
                  <input
                    value={blackout}
                    placeholder="YYYY-MM-DD"
                    onChange={(event) => setBlackout(event.target.value)}
                    data-testid="phone-blackout-input"
                  />
                </label>
                <div className="phone-actions">
                  <button
                    className="btn btn-ghost"
                    type="button"
                    onClick={() => {
                      if (!/^\d{4}-\d{2}-\d{2}$/.test(blackout.trim())) return;
                      setDraft({
                        ...draft,
                        blackoutDates: [...new Set([...draft.blackoutDates, blackout.trim()])].sort(),
                      });
                      setBlackout("");
                    }}
                  >
                    Add blackout date
                  </button>
                </div>
                {draft.blackoutDates.length > 0 && (
                  <p className="phone-meta">
                    {draft.blackoutDates.map((day) => (
                      <button
                        key={day}
                        className="btn btn-ghost"
                        type="button"
                        onClick={() =>
                          setDraft({ ...draft, blackoutDates: draft.blackoutDates.filter((item) => item !== day) })
                        }
                      >
                        {day} ×
                      </button>
                    ))}
                  </p>
                )}
                <div className="phone-actions">
                  <button className="btn btn-primary" type="submit" data-testid="phone-settings-save">
                    Save settings
                  </button>
                  <button className="btn btn-ghost" type="button" onClick={() => setSettingsOpen(false)}>
                    Close
                  </button>
                </div>
              </form>
            )}
            {rescheduleId && (
              <div className="phone-settings" data-testid="phone-reschedule">
                <h2>Pick a new time</h2>
                <div className="phone-slot-list">
                  {slots.map((slot) => (
                    <button
                      key={slot.slotStart}
                      className="btn btn-ghost"
                      type="button"
                      onClick={() => void moveToSlot(slot.slotStart)}
                    >
                      {slot.label}
                    </button>
                  ))}
                </div>
                <button className="btn btn-ghost" type="button" onClick={() => setRescheduleId(null)}>
                  Cancel
                </button>
              </div>
            )}
            {grouped.length === 0 ? (
              <div className="empty">
                <h2>{range === "today" ? "No phone interviews today" : "No phone interviews this week"}</h2>
                <p>When Terry books a slot, it shows up here for {info.short} only.</p>
              </div>
            ) : (
              grouped.map(([day, rows]) => (
                <section key={day} className="phone-day">
                  <h2>{formatPrettyDate(day)}</h2>
                  {rows.map((booking) => (
                    <article key={booking.id} className="phone-card" data-testid="phone-card">
                      <header>
                        <strong>
                          {booking.name}
                          {booking.submittedBefore && (
                            <span className="phone-flag" data-testid="phone-submitted-before">
                              {booking.submittedBefore.message}
                            </span>
                          )}
                        </strong>
                        <span className={statusClass(booking.status)}>{STATUS_LABELS[booking.status]}</span>
                      </header>
                      <p className="phone-meta">{booking.slotLabel}</p>
                      <div className="phone-call-row">
                        <a className="phone-call" href={`tel:${booking.phone}`} data-testid="phone-call">
                          {booking.phoneLabel}
                        </a>
                        <button
                          className="btn btn-ghost phone-copy"
                          type="button"
                          data-testid="phone-copy"
                          onClick={() => void copyPhone(booking.phone, booking.phoneLabel)}
                        >
                          {copied === booking.phone ? "Copied" : "Copy"}
                        </button>
                      </div>
                      <p className="phone-meta">{booking.sourceLabel}</p>
                      {booking.notes && <p className="phone-meta">{booking.notes}</p>}
                      {booking.status === "booked" && (
                        <div className="phone-actions">
                          <button
                            className="btn btn-primary"
                            type="button"
                            disabled={pendingId === booking.id}
                            onClick={() => void act(booking.id, "completed")}
                          >
                            Completed
                          </button>
                          <button
                            className="btn btn-ghost"
                            type="button"
                            disabled={pendingId === booking.id}
                            onClick={() => void act(booking.id, "no_answer")}
                          >
                            No answer
                          </button>
                          <button
                            className="btn btn-ghost"
                            type="button"
                            disabled={pendingId === booking.id}
                            onClick={() => void openReschedule(booking.id)}
                          >
                            Reschedule
                          </button>
                          <button
                            className="btn btn-ghost"
                            type="button"
                            data-testid="phone-move-in-person"
                            disabled={pendingId === booking.id}
                            onClick={() => void act(booking.id, "move_to_in_person")}
                          >
                            Move to in-person interview
                          </button>
                          <button
                            className="btn btn-ghost"
                            type="button"
                            disabled={pendingId === booking.id}
                            onClick={() => void act(booking.id, "not_a_fit")}
                          >
                            Not a fit
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </section>
              ))
            )}
          </section>
        )}
        <PhotoCredit office={office} />
      </main>
    </div>
  );
}
