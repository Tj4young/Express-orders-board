import { createHmac, timingSafeEqual } from "crypto";

export function verifyWhippySignature(rawBody: string, header: string | null, apiKey: string, now = Date.now()): boolean {
  if (!header || !apiKey) return false;
  const parts = Object.fromEntries(
    header.split(",").map((part) => {
      const [key, ...rest] = part.trim().split("=");
      return [key, rest.join("=")];
    }),
  );
  const timestamp = Number(parts.t);
  const signature = parts.v1 ?? "";
  if (!Number.isFinite(timestamp) || Math.abs(Math.floor(now / 1000) - timestamp) > 300) return false;
  const computed = createHmac("sha256", apiKey).update(`${timestamp}.${rawBody}`).digest("base64").replace(/=+$/, "");
  const left = Buffer.from(signature);
  const right = Buffer.from(computed);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
