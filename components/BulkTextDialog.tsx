"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

import {
  BULK_SMS_WARN,
  defaultBulkTemplate,
  previewBulkMessage,
  type BulkSkip,
  type BulkTextList,
} from "@/lib/bulkText";
import type { OfficeId } from "@/lib/types";

import "./bulk-text.css";

const PASSCODE_KEY = "express-orders-passcode";
const SENDER_KEY = "express-scheduler-note-author";

type Preview = {
  ready: boolean;
  reason: string;
  count: number;
  skipped: BulkSkip[];
  recipients: Array<{ id: string; name: string; firstName: string; skipReason: string | null }>;
};

type SendResult = {
  sent: number;
  skipped: BulkSkip[];
  failed: BulkSkip[];
};

async function bulkFetch(body: unknown) {
  const headers = new Headers({ "Content-Type": "application/json" });
  const passcode = window.localStorage.getItem(PASSCODE_KEY) ?? "";
  if (passcode) headers.set("x-team-passcode", passcode);
  const response = await fetch("/api/bulk-text", {
    method: "POST",
    headers,
    cache: "no-store",
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as Preview & SendResult & { error?: string };
  if (!response.ok) throw new Error(payload.error || "The texts didn't send.");
  return payload;
}

export function BulkTextDialog({
  office,
  list,
  ids,
  orderId,
  position,
  unlocked,
  onNeedUnlock,
  onClose,
  onSent,
}: {
  office: OfficeId;
  list: BulkTextList;
  ids: string[];
  orderId?: string;
  position?: string;
  unlocked: boolean;
  onNeedUnlock: () => void;
  onClose: () => void;
  onSent: () => void;
}) {
  const [message, setMessage] = useState(() => defaultBulkTemplate(list, office, { position }));
  const [senderName, setSenderName] = useState("");
  const [overrideRecent, setOverrideRecent] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<SendResult | null>(null);

  const sampleFirst = preview?.recipients.find((item) => !item.skipReason)?.firstName ?? preview?.recipients[0]?.firstName ?? "";
  const check = useMemo(
    () => previewBulkMessage(message, sampleFirst, { office, position }),
    [message, sampleFirst, office, position],
  );
  const longest = useMemo(() => {
    const people = preview?.recipients.filter((item) => !item.skipReason) ?? [];
    if (people.length === 0) return check;
    return people
      .map((person) => previewBulkMessage(message, person.firstName, { office, position }))
      .reduce((worst, item) => ((item.length ?? 9999) > (worst.length ?? 9999) ? item : worst));
  }, [preview, message, office, position, check]);

  useEffect(() => {
    setSenderName(window.localStorage.getItem(SENDER_KEY) ?? "");
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    void bulkFetch({
      office,
      list,
      ids,
      orderId,
      overrideRecent,
      action: "preview",
    })
      .then((payload) => {
        setPreview(payload);
        setError("");
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "The recipient list didn't load."));
  }, [office, list, ids, orderId, overrideRecent]);

  const blocked = Boolean(longest.error) || !preview || preview.count === 0 || !preview.ready;

  return createPortal(
    <div className="backdrop" onMouseDown={onClose}>
      <div
        className="dialog bulk-dialog"
        role="dialog"
        aria-modal="true"
        data-testid="bulk-text-dialog"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <p className="eyebrow">Text selected</p>
        <h2>Compose a text</h2>
        <p className="hint">
          {"{first name}"} fills in per person, or Hi there when the first name is missing. One SMS segment is 160 characters. Emoji cannot be sent.
        </p>
        <label className="field wide">
          Your name
          <input
            value={senderName}
            data-testid="bulk-sender"
            placeholder="Alex"
            onChange={(event) => {
              setSenderName(event.target.value);
              window.localStorage.setItem(SENDER_KEY, event.target.value);
              setConfirming(false);
            }}
          />
        </label>
        <label className="field wide">
          Message
          <textarea
            rows={4}
            value={message}
            data-testid="bulk-message"
            onChange={(event) => {
              setMessage(event.target.value);
              setConfirming(false);
            }}
          />
        </label>
        <p
          className={`bulk-count${longest.error ? " is-bad" : longest.warning ? " is-warn" : ""}`}
          data-testid="bulk-char-count"
        >
          {longest.length == null ? "Not plain text" : `${longest.length} / ${BULK_SMS_WARN}`}
          {longest.error ? ` · ${longest.error}` : ""}
          {!longest.error && longest.warning ? ` · ${longest.warning}` : ""}
        </p>
        <pre className="bulk-preview" data-testid="bulk-preview">
          {check.body}
        </pre>
        <label className="select-all-row">
          <input
            type="checkbox"
            checked={overrideRecent}
            data-testid="bulk-override-recent"
            onChange={(event) => {
              setOverrideRecent(event.target.checked);
              setConfirming(false);
            }}
          />
          Text people who were texted in the last 24 hours
        </label>
        <p data-testid="bulk-recipient-count">
          {preview
            ? `${preview.count} recipient${preview.count === 1 ? "" : "s"} after filters`
            : "Counting recipients…"}
          {preview?.skipped.length ? ` · ${preview.skipped.length} skipped` : ""}
        </p>
        {preview && preview.skipped.length > 0 && (
          <ul className="bulk-skipped" data-testid="bulk-skipped">
            {preview.skipped.map((item) => (
              <li key={item.id}>
                {item.name}: {item.reason}
              </li>
            ))}
          </ul>
        )}
        {preview && !preview.ready && (
          <p className="form-error" data-testid="bulk-not-setup">
            {preview.reason || "Texting not set up yet"}
          </p>
        )}
        {result && (
          <p data-testid="bulk-send-result">
            Sent {result.sent}. Skipped {result.skipped.length}. Failed {result.failed.length}.
          </p>
        )}
        {result && result.skipped.length > 0 && (
          <ul className="bulk-skipped">
            {result.skipped.map((item) => (
              <li key={`sent-skip-${item.id}`}>
                {item.name}: {item.reason}
              </li>
            ))}
          </ul>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button className="btn btn-ghost" type="button" onClick={onClose}>
            {result ? "Close" : "Cancel"}
          </button>
          {!result &&
            (!confirming ? (
              <button
                className="btn btn-primary"
                type="button"
                data-testid="bulk-review"
                disabled={blocked || !senderName.trim()}
                onClick={() => setConfirming(true)}
              >
                Review and confirm
              </button>
            ) : (
              <button
                className="btn btn-primary"
                type="button"
                data-testid="bulk-confirm"
                disabled={busy}
                onClick={() => {
                  if (!unlocked) {
                    onNeedUnlock();
                    setError("Unlock with the team passcode, then confirm.");
                    return;
                  }
                  setBusy(true);
                  setError("");
                  void bulkFetch({
                    office,
                    list,
                    ids,
                    orderId,
                    body: message,
                    senderName,
                    overrideRecent,
                    action: "send",
                    confirm: true,
                  })
                    .then((payload) => {
                      setResult({ sent: payload.sent, skipped: payload.skipped ?? [], failed: payload.failed ?? [] });
                      onSent();
                    })
                    .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "The texts didn't send."))
                    .finally(() => setBusy(false));
                }}
              >
                {busy ? "Sending…" : `Confirm send to ${preview?.count ?? 0}`}
              </button>
            ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
