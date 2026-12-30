import { BoardError } from "./board";
import type { OfficeId } from "./types";

export type OfficeWhippyConfig = {
  office: OfficeId;
  apiKey: string;
  channelId: string;
  apiKeyVar: string;
  channelVar: string;
};

export function officeWhippyConfig(office: OfficeId): OfficeWhippyConfig {
  if (office === "tempe") {
    return {
      office,
      apiKey: process.env.WHIPPY_TEMPE_API_KEY?.trim() ?? "",
      channelId: process.env.WHIPPY_TEMPE_CHANNEL_ID?.trim() ?? "",
      apiKeyVar: "WHIPPY_TEMPE_API_KEY",
      channelVar: "WHIPPY_TEMPE_CHANNEL_ID",
    };
  }
  return {
    office,
    apiKey: process.env.WHIPPY_MESA_API_KEY?.trim() || process.env.WHIPPY_API_KEY?.trim() || "",
    channelId: process.env.WHIPPY_MESA_CHANNEL_ID?.trim() || process.env.WHIPPY_CHANNEL_ID?.trim() || "",
    apiKeyVar: process.env.WHIPPY_MESA_API_KEY?.trim() ? "WHIPPY_MESA_API_KEY" : "WHIPPY_API_KEY",
    channelVar: process.env.WHIPPY_MESA_CHANNEL_ID?.trim() ? "WHIPPY_MESA_CHANNEL_ID" : "WHIPPY_CHANNEL_ID",
  };
}

export function requireOfficeWhippy(office: OfficeId): OfficeWhippyConfig {
  const config = officeWhippyConfig(office);
  if (!config.apiKey) {
    throw new BoardError(`${config.apiKeyVar} is not set.`, 503);
  }
  if (!config.channelId) {
    throw new BoardError(`${config.channelVar} is not set.`, 503);
  }
  return config;
}

export function whippyApiKeys(): string[] {
  return [
    process.env.WHIPPY_API_KEY?.trim() ?? "",
    process.env.WHIPPY_MESA_API_KEY?.trim() ?? "",
    process.env.WHIPPY_TEMPE_API_KEY?.trim() ?? "",
  ].filter(Boolean);
}
