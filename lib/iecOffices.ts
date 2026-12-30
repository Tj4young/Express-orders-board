import { getClient } from "./clientConfig";
import type { OfficeId } from "./types";
import type { IecPositionType } from "./iecTypes";

const IEC = getClient("iec");

/**
 * Office-specific copy for IEC texts. Tempe address and email stay blank until
 * that office supplies them. IEC itself is Mesa only.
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
    address: IEC.expressOfficeAddress,
    addressNote: IEC.expressOfficeAddressNote,
    email: IEC.expressOfficeEmail,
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
  name: IEC.name,
  interviewAddress: IEC.interviewAddress,
  startAddress: IEC.startAddress,
  startAddressShort: "1352 W Southern Ave, Mesa",
};

export const IEC_POSITION_TYPES: { id: IecPositionType; label: string }[] = IEC.positions.map((item) => ({
  id: item.id,
  label: item.label,
}));

export const IEC_DEFAULT_PAY: Record<IecPositionType, string> = {
  gen_csr: IEC.positions.find((item) => item.id === "gen_csr")?.pay ?? "",
  admissions: IEC.positions.find((item) => item.id === "admissions")?.pay ?? "",
  financial_aid: IEC.positions.find((item) => item.id === "financial_aid")?.pay ?? "",
  collections: IEC.positions.find((item) => item.id === "collections")?.pay ?? "",
  other: IEC.positions.find((item) => item.id === "other")?.pay ?? "",
};

export const IEC_INTERVIEW_CONTACTS = IEC.interviewContacts;
export const IEC_START_CONTACTS = IEC.startContacts;
export const IEC_DEFAULT_DRESS_CODE = IEC.dress;
export const IEC_DEFAULT_START_TIME = IEC.defaultStartTime;
export const IEC_DEFAULT_ARRIVE_BY = IEC.defaultArriveBy;
export const IEC_DEFAULT_HOURS = IEC.defaultHours;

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
