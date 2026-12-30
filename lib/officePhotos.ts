import type { OfficeId } from "./types";

export type OfficePhoto = {
  src: string;
  alt: string;
  credit: string;
  license: string;
  licenseUrl: string;
  sourceUrl: string;
};

/**
 * Office hero photos. Swap Mesa by changing `src` (and the credit fields)
 * to another file in /public/backgrounds.
 */
export const OFFICE_PHOTOS: Record<OfficeId, OfficePhoto> = {
  tempe: {
    src: "/backgrounds/tempe-town-lake.webp",
    alt: "Tempe Town Lake at night, with the illuminated bridge reflected in the water",
    credit: "Roy Serafin / Pexels",
    license: "Pexels License",
    licenseUrl: "https://www.pexels.com/license/",
    sourceUrl: "https://www.pexels.com/photo/tempe-town-lake-bridge-illuminated-at-night-36845788/",
  },
  mesa: {
    src: "/backgrounds/mesa-superstition.webp",
    alt: "Sunrise over the Superstition Mountains near Mesa, Arizona",
    credit: "Papillon One / Pexels",
    license: "Pexels License",
    licenseUrl: "https://www.pexels.com/license/",
    sourceUrl: "https://www.pexels.com/photo/superstitions-sunrise-5-28435584/",
  },
};
