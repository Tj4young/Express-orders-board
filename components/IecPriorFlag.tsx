"use client";

import type { PriorSummary } from "@/lib/iecPrior";
import { priorTooltip } from "@/lib/iecPrior";

export function IecPriorFlag({
  prior,
  acknowledged,
  onAcknowledge,
}: {
  prior: PriorSummary;
  acknowledged: boolean;
  onAcknowledge: (value: boolean) => void;
}) {
  return (
    <div className={`iec-prior-flag${prior.severe ? " is-severe" : ""}`} data-testid="iec-prior-flag" role="status">
      <strong>{prior.message}</strong>
      <label>
        <input
          type="checkbox"
          checked={acknowledged}
          data-testid="iec-prior-ack"
          onChange={(event) => onAcknowledge(event.target.checked)}
        />
        Submit anyway
      </label>
    </div>
  );
}

export function IecPriorBadge({ prior }: { prior: PriorSummary | null | undefined }) {
  if (!prior) return null;
  return (
    <span
      className={`iec-prior-badge${prior.severe ? " is-severe" : ""}`}
      data-testid="iec-prior-badge"
      title={priorTooltip(prior)}
    >
      Prior: {prior.count} · {prior.lastResult}
    </span>
  );
}
