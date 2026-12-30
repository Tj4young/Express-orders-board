"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

import { DEFAULT_IEC_INFO, mapsUrl } from "@/lib/iecInfo";
import type { IecInfo } from "@/lib/iecTypes";

const TABS = [
  "Interview",
  "Location",
  "Dress code",
  "Pay & schedule",
  "Your first day",
  "Timekeeping & pay",
  "Attendance",
] as const;

type Tab = (typeof TABS)[number];

export function IecPublicInfo() {
  const [info, setInfo] = useState<IecInfo>(DEFAULT_IEC_INFO);
  const [tab, setTab] = useState<Tab>("Interview");

  useEffect(() => {
    void fetch("/api/iec/info", { cache: "no-store" })
      .then((response) => response.json())
      .then((body: { info?: IecInfo }) => {
        if (body.info) setInfo(body.info);
      })
      .catch(() => undefined);
  }, []);

  return (
    <div className="iec-public">
      <header className="iec-public-head">
        <Image src="/express-logo.png" alt="Express Employment Professionals" width={498} height={156} priority />
        <p className="iec-public-lockup">International Education Corporation</p>
        <h1>IEC interview and first day</h1>
      </header>
      <nav className="iec-public-tabs" aria-label="IEC details">
        {TABS.map((item) => (
          <button
            key={item}
            type="button"
            className={tab === item ? "is-active" : ""}
            onClick={() => setTab(item)}
          >
            {item}
          </button>
        ))}
      </nav>
      <section className="iec-public-card">
        {tab === "Interview" && (
          <>
            <h2>Interview</h2>
            <p>{info.interviewDays}</p>
            <p>{info.typicalTimes}</p>
            <p>{info.interviewFlow}</p>
            <p>{info.candidatePrep}</p>
          </>
        )}
        {tab === "Location" && (
          <>
            <h2>Location</h2>
            <p>{info.interviewAddress}</p>
            <a href={mapsUrl(info.interviewAddress)} target="_blank" rel="noreferrer">
              Open in Google Maps
            </a>
          </>
        )}
        {tab === "Dress code" && (
          <>
            <h2>Dress code</h2>
            <p>{info.dressCode}</p>
            <h3>OK</h3>
            <p>{info.dressOk}</p>
            <h3>Not OK</h3>
            <p>{info.dressNotOk}</p>
          </>
        )}
        {tab === "Pay & schedule" && (
          <>
            <h2>Pay and schedule</h2>
            <p>{info.roles}</p>
            <p>{info.payNotes}</p>
            <p>{info.schedule}</p>
            <p>{info.admissionsNote}</p>
          </>
        )}
        {tab === "Your first day" && (
          <>
            <h2>Your first day</h2>
            <p>{info.arriveBy}</p>
            <p>Ask for {info.startContacts}.</p>
            <p>{info.startAddress}</p>
          </>
        )}
        {tab === "Timekeeping & pay" && (
          <>
            <h2>Timekeeping and pay</h2>
            <p>{info.timekeeping}</p>
          </>
        )}
        {tab === "Attendance" && (
          <>
            <h2>Attendance</h2>
            <p>{info.attendance}</p>
          </>
        )}
      </section>
    </div>
  );
}
