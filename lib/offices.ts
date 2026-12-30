import type { OfficeId } from "./types";

const DEFAULT_ZIP_RECRUITER_URL = "https://www.ziprecruiter.com/emp/candidates";

export const OFFICES: Record<
  OfficeId,
  { id: OfficeId; name: string; short: string; city: string; zipRecruiterUrl: string }
> = {
  tempe: {
    id: "tempe",
    name: "Express Tempe",
    short: "Tempe",
    city: "Tempe, AZ",
    zipRecruiterUrl: DEFAULT_ZIP_RECRUITER_URL,
  },
  mesa: {
    id: "mesa",
    name: "Express Mesa",
    short: "Mesa",
    city: "Mesa, AZ",
    zipRecruiterUrl: DEFAULT_ZIP_RECRUITER_URL,
  },
};

export function officeZipRecruiterUrl(office: OfficeId): string {
  return OFFICES[office].zipRecruiterUrl;
}

export const OFFICE_IDS: OfficeId[] = ["tempe", "mesa"];

export function officeName(office: OfficeId): string {
  return OFFICES[office].name;
}

export const SHIFT_SUGGESTIONS = [
  "1st Shift",
  "2nd Shift",
  "3rd Shift",
  "Days",
  "Nights",
  "Swing",
  "Weekends",
];
