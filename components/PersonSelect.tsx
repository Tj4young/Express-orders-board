"use client";

import { useEffect, useRef } from "react";

export function PersonSelect({
  id,
  name,
  checked,
  onChange,
}: {
  id: string;
  name: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="person-select">
      <input
        type="checkbox"
        checked={checked}
        data-testid="person-select"
        data-person-id={id}
        aria-label={`Select ${name}`}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

export function SelectAllHeader({
  visibleIds,
  selectedIds,
  onToggle,
}: {
  visibleIds: string[];
  selectedIds: Set<string>;
  onToggle: (selectAll: boolean) => void;
}) {
  const selectedVisible = visibleIds.filter((id) => selectedIds.has(id)).length;
  const allSelected = visibleIds.length > 0 && selectedVisible === visibleIds.length;
  const partial = selectedVisible > 0 && !allSelected;
  const box = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (box.current) box.current.indeterminate = partial;
  }, [partial]);
  return (
    <div className="select-all-row" data-testid="select-all-header">
      <label>
        <input
          ref={box}
          type="checkbox"
          checked={allSelected}
          data-testid="select-all"
          disabled={visibleIds.length === 0}
          onChange={(event) => onToggle(event.target.checked)}
        />
        Select all
      </label>
      <span>
        {selectedVisible} of {visibleIds.length} shown
      </span>
    </div>
  );
}
