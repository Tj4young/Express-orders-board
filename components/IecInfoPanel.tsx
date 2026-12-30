"use client";

import { useState } from "react";

import { mapsUrl } from "@/lib/iecInfo";
import type { IecInfo } from "@/lib/iecTypes";

const FIELDS: { key: keyof Omit<IecInfo, "updatedAt">; label: string; wide?: boolean }[] = [
  { key: "company", label: "Company" },
  { key: "companyNote", label: "Company note" },
  { key: "roles", label: "Roles", wide: true },
  { key: "interviewAddress", label: "Interview location", wide: true },
  { key: "interviewDays", label: "Interview days" },
  { key: "typicalTimes", label: "Typical times" },
  { key: "interviewFlow", label: "Interview flow", wide: true },
  { key: "interviewContacts", label: "Interview contacts", wide: true },
  { key: "dressCode", label: "Dress code" },
  { key: "dressOk", label: "Dress code OK", wide: true },
  { key: "dressNotOk", label: "Dress code not OK", wide: true },
  { key: "candidatePrep", label: "IEC interview prep", wide: true },
  { key: "expressPrep", label: "Express interview prep", wide: true },
  { key: "payNotes", label: "Positions and pay", wide: true },
  { key: "schedule", label: "Schedule" },
  { key: "arriveBy", label: "Arrive by" },
  { key: "startContacts", label: "Start-day contacts", wide: true },
  { key: "admissionsNote", label: "Admissions note", wide: true },
  { key: "timekeeping", label: "Timekeeping", wide: true },
  { key: "attendance", label: "Attendance" },
  { key: "expressMesaAddress", label: "Express Mesa address", wide: true },
  { key: "expressMesaNote", label: "Express Mesa note" },
  { key: "expressMesaEmail", label: "Express Mesa email" },
  { key: "startAddress", label: "Start-day address", wide: true },
];

const PROCESS = [
  { stage: "1. Express interview", text: "Express confirmation goes out when the Express interview date and time are saved." },
  { stage: "2. IEC interview", text: "IEC confirmation goes out when the IEC interview date and time are saved." },
  { stage: "3. Reminder", text: "Evening-before reminder at 5:00 PM Arizona time if the interview is not confirmed, plus one 8:00 AM nudge only if still unconfirmed." },
  { stage: "4. Hire outcome", text: "The hire text goes out when the candidate is marked Hired with a start date and time. Not selected and No-show texts are manual." },
  { stage: "5. Start", text: "Start reminder the evening before at 5:00 PM. A 6:30 AM text goes out only if the start is still unconfirmed." },
];

export function IecInfoPanel({
  info,
  unlocked,
  onSave,
}: {
  info: IecInfo;
  unlocked: boolean;
  onSave: (next: IecInfo) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(info);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <section className="iec-info" data-testid="iec-info-panel">
      <div className="section-head">
        <h2>IEC info</h2>
        {unlocked && !editing && (
          <button
            className="btn btn-ghost"
            type="button"
            onClick={() => {
              setForm(info);
              setEditing(true);
            }}
          >
            Edit info
          </button>
        )}
      </div>
      <p className="lede">Everything the desks need for IEC interviews, in one place. Texts use these details.</p>

      {!editing ? (
        <div className="iec-info-grid">
          <article className="iec-day-card">
            <p className="eyebrow">Company</p>
            <h3>{info.company}</h3>
            <p>{info.companyNote}</p>
            <p>{info.roles}</p>
          </article>
          <article className="iec-day-card">
            <p className="eyebrow">Interview location</p>
            <p>{info.interviewAddress}</p>
            <a className="btn btn-primary" href={mapsUrl(info.interviewAddress)} target="_blank" rel="noreferrer">
              Open in Google Maps
            </a>
          </article>
          <article className="iec-day-card">
            <p className="eyebrow">Interview days and times</p>
            <p>{info.interviewDays}</p>
            <p>Typical times: {info.typicalTimes}</p>
          </article>
          <article className="iec-day-card">
            <p className="eyebrow">Ask for</p>
            <p>{info.interviewContacts}</p>
            <p>Dress code: {info.dressCode}</p>
            <p>OK: {info.dressOk}</p>
            <p>Not OK: {info.dressNotOk}</p>
          </article>
          <article className="iec-day-card">
            <p className="eyebrow">IEC interview prep</p>
            <p>{info.candidatePrep}</p>
            <p>Express interview: {info.expressPrep}</p>
          </article>
          <article className="iec-day-card">
            <p className="eyebrow">Positions and pay</p>
            <p>{info.payNotes}</p>
          </article>
          <article className="iec-day-card">
            <p className="eyebrow">Schedule and start</p>
            <p>{info.schedule}</p>
            <p>Arrive by {info.arriveBy}</p>
            <p>Start-day contact: {info.startContacts}</p>
            <p>{info.admissionsNote}</p>
          </article>
          <article className="iec-day-card">
            <p className="eyebrow">Timekeeping and attendance</p>
            <p>{info.timekeeping}</p>
            <p>{info.attendance}</p>
          </article>
          <article className="iec-day-card">
            <p className="eyebrow">Express Mesa office</p>
            <p>{info.expressMesaAddress}</p>
            <p>{info.expressMesaNote}</p>
            <p>{info.expressMesaEmail}</p>
          </article>
        </div>
      ) : (
        <form
          className="iec-day-card"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            setError("");
            void onSave(form)
              .then(() => setEditing(false))
              .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "That didn't save."))
              .finally(() => setBusy(false));
          }}
        >
          <div className="form-grid">
            {FIELDS.map((field) => (
              <label key={field.key} className={`field${field.wide ? " wide" : ""}`}>
                {field.label}
                <textarea
                  rows={field.wide ? 2 : 1}
                  value={form[field.key]}
                  onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.value }))}
                />
              </label>
            ))}
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button className="btn btn-ghost" type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save IEC info"}
            </button>
          </div>
        </form>
      )}

      <article className="iec-day-card" data-testid="iec-process">
        <p className="eyebrow">Process at a glance</p>
        <ol className="iec-process">
          {PROCESS.map((item) => (
            <li key={item.stage}>
              <strong>{item.stage}</strong>
              <span>{item.text}</span>
            </li>
          ))}
        </ol>
      </article>
    </section>
  );
}
