"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { OFFICES, officeZipRecruiterUrl } from "@/lib/offices";
import type { OfficeId } from "@/lib/types";

import { OfficeBackdrop, PhotoCredit } from "./OfficeBackdrop";
import { useOffice } from "./OfficeProvider";
import { SiteHeader } from "./SiteHeader";
import { ZipApplicantsPanel } from "./ZipApplicantsPanel";

export function ZipView({ office }: { office: OfficeId }) {
  const router = useRouter();
  const { office: selectedOffice } = useOffice();
  const info = OFFICES[office];

  useEffect(() => {
    if (selectedOffice !== office) router.replace(`/${selectedOffice}/zip`);
  }, [office, router, selectedOffice]);

  return (
    <div className={`page page-office page-${office}`}>
      <OfficeBackdrop office={office} />
      <SiteHeader active="zip" />
      <main id="content" className="wrap board-main office-surface" data-testid="zip-tab">
        <div className="page-intro">
          <div>
            <p className="eyebrow">{info.name}</p>
            <h1>ZipRecruiter</h1>
            <p className="lede">
              Applicants for {info.short} stay on this desk. Select people to text, move someone to the pipeline, or mark
              not a fit. Tempe and Mesa never share this list.
            </p>
          </div>
          <div className="intro-actions">
            <a
              className="btn btn-primary"
              href={officeZipRecruiterUrl(office)}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="open-ziprecruiter"
            >
              Open ZipRecruiter
            </a>
          </div>
        </div>
        <ZipApplicantsPanel office={office} />
        <PhotoCredit office={office} />
      </main>
    </div>
  );
}
