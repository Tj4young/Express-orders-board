"use client";

import { OFFICES } from "@/lib/offices";
import type { OfficeId } from "@/lib/types";

import { useOffice } from "./OfficeProvider";

export function OfficeToggle() {
  const { office, setOffice } = useOffice();
  return (
    <div className="office-toggle" role="group" aria-label="Office" data-testid="office-toggle">
      {(["tempe", "mesa"] as OfficeId[]).map((id) => (
        <button
          key={id}
          type="button"
          className={office === id ? "is-active" : undefined}
          aria-pressed={office === id}
          data-testid={`office-toggle-${id}`}
          onClick={() => setOffice(id)}
        >
          {OFFICES[id].short}
        </button>
      ))}
    </div>
  );
}
