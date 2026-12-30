"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

import { renderSelectedText, selectedTextCount, selectedTextWarning } from "@/lib/iecSelectedText";

import "./selected-text.css";

export function SelectedTextBar({
  selectedCount,
  textingOff,
  unlocked,
  previewFirstName,
  onClear,
  onNeedUnlock,
  onSend,
}: {
  selectedCount: number;
  textingOff: boolean;
  unlocked: boolean;
  previewFirstName?: string;
  onClear: () => void;
  onNeedUnlock: () => void;
  onSend: (message: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("Hi {first name}, ");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const count = selectedTextCount(message);
  const warning = selectedTextWarning(message);
  const preview = useMemo(() => renderSelectedText(message, previewFirstName ?? ""), [message, previewFirstName]);
  const blankPreview = useMemo(() => renderSelectedText(message, ""), [message]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open]);

  if (selectedCount === 0 && !open) return null;

  return (
    <>
      <div className="selected-text-bar" data-testid="selected-text-bar">
        <strong data-testid="selected-text-count">{selectedCount} selected</strong>
        <button
          className="btn btn-primary"
          type="button"
          data-testid="selected-text-open"
          disabled={selectedCount === 0}
          onClick={() => {
            setOpen(true);
            setConfirming(false);
            setError("");
          }}
        >
          {textingOff ? "IEC texting is off" : "Text selected"}
        </button>
        <button className="btn btn-ghost" type="button" data-testid="selected-text-clear" onClick={onClear}>
          Clear
        </button>
      </div>

      {open &&
        createPortal(
        <div className="backdrop" data-testid="selected-text-backdrop" onMouseDown={() => setOpen(false)}>
          <div
            className="dialog"
            role="dialog"
            aria-modal="true"
            data-testid="selected-text-dialog"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <p className="eyebrow">Text selected</p>
            <h2>Write the text</h2>
            <p className="hint">
              Use {"{first name}"} for the first name. Empty names become Hi there. One segment is 160 characters.
            </p>
            <label className="field wide">
              Message
              <textarea
                rows={4}
                value={message}
                data-testid="selected-text-message"
                onChange={(event) => {
                  setMessage(event.target.value);
                  setConfirming(false);
                }}
              />
            </label>
            <p
              className={`selected-text-count${warning ? " is-warning" : ""}`}
              data-testid="selected-text-chars"
            >
              {count == null ? "No emoji" : `${count} / 160 GSM-7`}
              {warning ? ` · ${warning}` : ""}
            </p>
            <pre className="selected-text-preview" data-testid="selected-text-preview">
              {previewFirstName?.trim() ? preview : blankPreview}
            </pre>
            {textingOff && (
              <p className="form-error" data-testid="selected-text-off">
                IEC texting is off
              </p>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <button className="btn btn-ghost" type="button" onClick={() => setOpen(false)}>
                Cancel
              </button>
              {!confirming ? (
                <button
                  className="btn btn-primary"
                  type="button"
                  data-testid="selected-text-review"
                  disabled={Boolean(warning) || !message.trim() || textingOff}
                  onClick={() => setConfirming(true)}
                >
                  Review and confirm
                </button>
              ) : (
                <button
                  className="btn btn-primary"
                  type="button"
                  data-testid="selected-text-confirm"
                  disabled={busy || textingOff}
                  onClick={() => {
                    if (textingOff) {
                      setError("IEC texting is off");
                      return;
                    }
                    if (!unlocked) {
                      onNeedUnlock();
                      setError("Unlock with the team passcode, then confirm.");
                      return;
                    }
                    setBusy(true);
                    setError("");
                    void onSend(message)
                      .then(() => {
                        setOpen(false);
                        setConfirming(false);
                      })
                      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "The texts didn't send."))
                      .finally(() => setBusy(false));
                  }}
                >
                  {busy ? "Sending…" : `Confirm send to ${selectedCount}`}
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
