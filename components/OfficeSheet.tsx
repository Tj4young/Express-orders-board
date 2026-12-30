"use client";

import { useEffect, type ReactNode } from "react";

export function OfficeSheet({
  open,
  title,
  eyebrow,
  onClose,
  children,
  wide = false,
}: {
  open: boolean;
  title: string;
  eyebrow?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <>
      <button
        className={`sheet-backdrop${open ? " is-open" : ""}`}
        type="button"
        aria-label={`Close ${title}`}
        tabIndex={open ? 0 : -1}
        onClick={onClose}
      />
      <section
        className={`office-sheet${open ? " is-open" : ""}${wide ? " is-wide" : ""}`}
        role="dialog"
        aria-modal={open}
        aria-hidden={open ? undefined : true}
        aria-label={title}
        inert={open ? undefined : true}
      >
        <header className="office-sheet-head">
          <div>
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            <h2>{title}</h2>
          </div>
          <button className="btn btn-ghost" type="button" onClick={onClose}>
            Close
          </button>
        </header>
        <div className="office-sheet-body">{children}</div>
      </section>
    </>
  );
}
