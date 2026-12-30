"use client";

import { TEXTING_NOT_SET_UP } from "@/lib/bulkText";

export function BulkTextBar({
  count,
  ready,
  unsetLabel = TEXTING_NOT_SET_UP,
  onText,
  onClear,
}: {
  count: number;
  ready: boolean;
  unsetLabel?: string;
  onText: () => void;
  onClear: () => void;
}) {
  if (count === 0) return null;
  return (
    <div className="bulk-text-bar" data-testid="bulk-text-bar">
      <strong data-testid="bulk-selected-count">
        {count} selected
      </strong>
      {ready ? (
        <button className="btn btn-primary" type="button" data-testid="text-selected" onClick={onText}>
          Text selected
        </button>
      ) : (
        <button className="btn is-unset" type="button" data-testid="text-selected" disabled>
          {unsetLabel}
        </button>
      )}
      <button className="btn btn-ghost" type="button" data-testid="clear-selected" onClick={onClear}>
        Clear
      </button>
    </div>
  );
}
