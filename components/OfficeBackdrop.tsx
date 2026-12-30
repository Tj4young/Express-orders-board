"use client";

import Image from "next/image";

import { OFFICE_PHOTOS } from "@/lib/officePhotos";
import type { OfficeId } from "@/lib/types";

export function OfficeBackdrop({ office }: { office: OfficeId }) {
  const photo = OFFICE_PHOTOS[office];
  return (
    <div className="office-backdrop" aria-hidden="true">
      <Image
        src={photo.src}
        alt=""
        fill
        priority
        sizes="100vw"
        className="office-backdrop-photo"
      />
      <div className="office-backdrop-shade" />
    </div>
  );
}

export function PhotoCredit({ office }: { office: OfficeId }) {
  const photo = OFFICE_PHOTOS[office];
  return (
    <p className="photo-credit">
      Photo:{" "}
      <a href={photo.sourceUrl} target="_blank" rel="noreferrer">
        {photo.credit}
      </a>
      {" · "}
      <a href={photo.licenseUrl} target="_blank" rel="noreferrer">
        {photo.license}
      </a>
    </p>
  );
}
