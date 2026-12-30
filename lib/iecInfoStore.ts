import "server-only";

import { mkdir, readFile, rename, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";

import { BoardError } from "./board";
import { DEFAULT_IEC_INFO, normalizeIecInfo, parseIecInfoInput } from "./iecInfo";
import type { IecInfo } from "./iecTypes";

const INFO_KEY = "express-iec-info:v1";

function redisEnv(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

async function redisCommand(env: { url: string; token: string }, args: string[]): Promise<unknown> {
  const response = await fetch(env.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new BoardError("The shared board database didn't respond. Try again in a moment.", 503);
  const payload = (await response.json()) as { result?: unknown; error?: string };
  if (payload.error) throw new BoardError("The shared board database rejected the update. Try again.", 503);
  return payload.result;
}

function infoFilePath(): string {
  if (process.env.IEC_INFO_FILE) return process.env.IEC_INFO_FILE;
  return path.join(process.cwd(), "data", "iec-info.json");
}

export async function readIecInfo(): Promise<IecInfo> {
  const env = redisEnv();
  if (env) {
    const result = await redisCommand(env, ["GET", INFO_KEY]);
    if (typeof result !== "string" || !result) return { ...DEFAULT_IEC_INFO };
    try {
      return normalizeIecInfo(JSON.parse(result));
    } catch {
      return { ...DEFAULT_IEC_INFO };
    }
  }
  if (process.env.VERCEL) {
    throw new BoardError(
      "This deployment has no shared database yet. In Vercel, add Upstash Redis, connect it to the project, then redeploy.",
      503,
    );
  }
  try {
    return normalizeIecInfo(JSON.parse(await readFile(infoFilePath(), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ...DEFAULT_IEC_INFO };
    throw error;
  }
}

export async function writeIecInfo(body: unknown): Promise<IecInfo> {
  const current = await readIecInfo();
  const next = parseIecInfoInput(body, current);
  const env = redisEnv();
  if (env) {
    await redisCommand(env, ["SET", INFO_KEY, JSON.stringify(next)]);
    return next;
  }
  if (process.env.VERCEL) {
    throw new BoardError(
      "This deployment has no shared database yet. In Vercel, add Upstash Redis, connect it to the project, then redeploy.",
      503,
    );
  }
  const filePath = infoFilePath();
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(next), "utf8");
  await rename(temporary, filePath);
  return next;
}
