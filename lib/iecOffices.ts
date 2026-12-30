import type { OfficeId } from "./types";
import type { IecPositionType } from "./iecTypes";

/**
 * Office-specific copy for IEC texts. Tempe address and email stay blank until
 * that office supplies them.
 */
export const EXPRESS_IEC_OFFICES: Record<
  OfficeId,
  {
    officeName: string;
    address: string;
    addressNote: string;
    email: string;
    signoffOffice: string;
  }
> = {
  mesa: {
    officeName: "Express Employment Mesa",
    address: "849 N. Dobson Rd. #107 Mesa AZ 85201",
    addressNote: "(Located inside the Mesa Riverview Complex)",
    email: "Jobs.MesaAz@expresspros.com",
    signoffOffice: "Express Employment Mesa",
  },
  tempe: {
    officeName: "Express Employment Tempe",
    address: "",
    addressNote: "",
    email: "",
    signoffOffice: "Express Employment Tempe",
  },
};

export const IEC_SITE = {
  name: "International Education Corporation",
  interviewAddress:
    "1352 W Southern Ave, Suite #1 Mesa, Arizona 85202 (last suite on the right side of the complex, look for the black door)",
  startAddress: "1352 W Southern Ave, Mesa, Arizona 85202",
  startAddressShort: "1352 W Southern Ave, Mesa",
};

export const IEC_POSITION_TYPES: { id: IecPositionType; label: string }[] = [
  { id: "gen_csr", label: "Gen CSR" },
  { id: "admissions", label: "Admissions" },
  { id: "financial_aid", label: "Financial Aid" },
  { id: "collections", label: "Collections" },
  { id: "other", label: "Other" },
];

export const IEC_DEFAULT_PAY: Record<IecPositionType, string> = {
  gen_csr: "$18/hr, then $20/hr after 90 days",
  admissions: "$18/hr, then $20/hr after 90 days",
  financial_aid: "$18/hr, then $20/hr after 90 days",
  collections: "$25/hr plus commission",
  other: "",
};

export const IEC_INTERVIEW_CONTACTS = ["Nicole", "Brandi", "Alex"];
export const IEC_START_CONTACTS = ["Brittney", "Nicole"];
export const IEC_DEFAULT_DRESS_CODE = "BUSINESS CASUAL";
export const IEC_DEFAULT_START_TIME = "08:00";
export const IEC_DEFAULT_ARRIVE_BY = "7:45AM";
export const IEC_DEFAULT_HOURS = "M-F, 8-hour shifts between 8 AM and 8 PM";

export function positionLabel(type: IecPositionType, custom = ""): string {
  if (type === "other") return custom.trim() || "Other";
  return IEC_POSITION_TYPES.find((item) => item.id === type)?.label ?? custom;
}

export function inferPositionType(position: string): IecPositionType {
  const value = position.trim().toLowerCase();
  if (value.includes("collection")) return "collections";
  if (value.includes("financial")) return "financial_aid";
  if (value.includes("admission")) return "admissions";
  if (value.includes("csr") || value.includes("call center") || value.includes("gen ")) return "gen_csr";
  return "other";
}

export function expressOfficeBlock(office: OfficeId): string {
  const info = EXPRESS_IEC_OFFICES[office];
  const lines = ["Express Employment Professionals"];
  if (info.address) lines.push(info.address);
  else lines.push("TODO: add this office's street address");
  if (info.addressNote) lines.push(info.addressNote);
  return lines.join("\n");
}
