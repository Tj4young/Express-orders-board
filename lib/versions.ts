import "server-only";

import path from "path";

import {
  bumpFileVersion,
  bumpRedisVersion,
  readFileVersion,
  readRedisVersions,
  redisEnv,
} from "./kvStore";

export const RECORD_VERSION_KEYS = {
  board: "express-orders-board:ver:v1",
  iec: "express-iec-pipeline:ver:v1",
  pipeline: "express-iec-outreach:ver:v1",
  tempePipeline: "express-office-pipeline:ver:v1:tempe",
  matches: "express-order-matches:ver:v1",
  zipTempe: "express-zip-applicants:ver:v1:tempe",
  zipMesa: "express-zip-applicants:ver:v1:mesa",
  scheduleTempe: "express-phone-interviews:ver:v1:tempe",
  scheduleMesa: "express-phone-interviews:ver:v1:mesa",
  inquiriesTempe: "express-scheduler-inquiries:ver:v1:tempe",
  inquiriesMesa: "express-scheduler-inquiries:ver:v1:mesa",
  iecInfo: "express-iec-info:ver:v1",
} as const;

export type RecordVersionName = keyof typeof RECORD_VERSION_KEYS;

export const RECORD_VERSION_NAMES = Object.keys(RECORD_VERSION_KEYS) as RecordVersionName[];

function boardFilePath(): string {
  if (process.env.BOARD_FILE) return process.env.BOARD_FILE;
  return path.join(process.cwd(), "data", "board.json");
}

function iecFilePath(): string {
  if (process.env.IEC_FILE) return process.env.IEC_FILE;
  return path.join(process.cwd(), "data", "iec.json");
}

function matchesFilePath(): string {
  if (process.env.MATCHES_FILE) return process.env.MATCHES_FILE;
  return path.join(process.cwd(), "data", "matches.json");
}

function pipelineFilePath(): string {
  if (process.env.IEC_PIPELINE_FILE) return process.env.IEC_PIPELINE_FILE;
  return path.join(process.cwd(), "data", "iec-pipeline.json");
}

function tempePipelineFilePath(): string {
  if (process.env.TEMPE_PIPELINE_FILE) return process.env.TEMPE_PIPELINE_FILE;
  return path.join(process.cwd(), "data", "tempe-pipeline.json");
}

function zipFilePath(office: "tempe" | "mesa"): string {
  const override = office === "tempe" ? process.env.ZIP_FILE_TEMPE : process.env.ZIP_FILE_MESA;
  if (override) return override;
  return path.join(process.cwd(), "data", `zip-applicants-${office}.json`);
}

function scheduleFilePath(office: "tempe" | "mesa"): string {
  const override = office === "tempe" ? process.env.SCHEDULE_FILE_TEMPE : process.env.SCHEDULE_FILE_MESA;
  if (override) return override;
  return path.join(process.cwd(), "data", `phone-interviews-${office}.json`);
}

function inquiryFilePath(office: "tempe" | "mesa"): string {
  const override = office === "tempe" ? process.env.INQUIRY_FILE_TEMPE : process.env.INQUIRY_FILE_MESA;
  if (override) return override;
  return path.join(process.cwd(), "data", `scheduler-inquiries-${office}.json`);
}

function infoFilePath(): string {
  if (process.env.IEC_INFO_FILE) return process.env.IEC_INFO_FILE;
  return path.join(process.cwd(), "data", "iec-info.json");
}

const FILE_PATHS: Record<RecordVersionName, () => string> = {
  board: boardFilePath,
  iec: iecFilePath,
  pipeline: pipelineFilePath,
  tempePipeline: tempePipelineFilePath,
  matches: matchesFilePath,
  zipTempe: () => zipFilePath("tempe"),
  zipMesa: () => zipFilePath("mesa"),
  scheduleTempe: () => scheduleFilePath("tempe"),
  scheduleMesa: () => scheduleFilePath("mesa"),
  inquiriesTempe: () => inquiryFilePath("tempe"),
  inquiriesMesa: () => inquiryFilePath("mesa"),
  iecInfo: infoFilePath,
};

export async function bumpNamedVersion(name: RecordVersionName): Promise<void> {
  const env = redisEnv();
  if (env) {
    await bumpRedisVersion(env, RECORD_VERSION_KEYS[name]);
    return;
  }
  await bumpFileVersion(FILE_PATHS[name]());
}

export async function readRecordVersions(): Promise<Record<RecordVersionName, string>> {
  const env = redisEnv();
  const versions = {} as Record<RecordVersionName, string>;
  if (env) {
    const values = await readRedisVersions(
      env,
      RECORD_VERSION_NAMES.map((name) => RECORD_VERSION_KEYS[name]),
    );
    RECORD_VERSION_NAMES.forEach((name, index) => {
      versions[name] = values[index] ?? "0";
    });
    return versions;
  }
  for (const name of RECORD_VERSION_NAMES) {
    versions[name] = await readFileVersion(FILE_PATHS[name]());
  }
  return versions;
}
