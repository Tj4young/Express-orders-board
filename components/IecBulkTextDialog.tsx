"use client";

import { useEffect, useMemo, useState } from "react";

import { previewPipelineMessage } from "@/lib/iecBulkGuards";
import { getClient } from "@/lib/clientConfig";

type Preview = {
  count: number;
  skipped: number;
  recipients: Array<{ id: string; name: string; phone: string; skipReason: string | null }>;
};

export function IecBulkTextDialog({
  unlocked,
  onClose,
  onNeedUnlock,
  send,
  loadPreview,
}: {
  unlocked: boolean;
  onClose: () => void;
  onNeedUnlock: () => void;
  send: (message: string) => Promise<void>;
  loadPreview: () => Promise<Preview>;
}) {
  const client = getClient("iec");
  const [message, setMessage] = useState(client.pipelineDefaultText);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const check = useMemo(() => previewPipelineMessage(message, "Alex"), [message]);
  const blank = useMemo(() => previewPipelineMessage(message, ""), [message]);

  useEffect(() => {
    void loadPreview()
      .then(setPreview)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "The recipient list didn't load."));
  }, [loadPreview]);

  return (
    <div className="iec-pipeline" data-testid="iec-bulk-text-dialog">
      <p className="eyebrow">Text pipeline</p>
      <h2>Send a pipeline text</h2>
      <p className="hint">One GSM-7 segment, 160 characters, no emoji, and no “call the office” wording. Use {"{first}"} for the first name.</p>
      <label className="field wide">
        Message
        <textarea
          rows={4}
          value={message}
          data-testid="iec-bulk-message"
          onChange={(event) => {
            setMessage(event.target.value);
            setConfirming(false);
          }}
        />
      </label>
      <p className="iec-pipeline-meta">
        {check.length == null ? "Not GSM-7" : `${check.length} / 160`}
        {check.error ? ` · ${check.error}` : ""}
      </p>
      <pre className="iec-bulk-preview" data-testid="iec-bulk-preview">
        {blank.body}
      </pre>
      <p data-testid="iec-bulk-count">
        {preview ? `${preview.count} recipient${preview.count === 1 ? "" : "s"} after filters` : "Counting recipients…"}
        {preview?.skipped ? ` · ${preview.skipped} skipped` : ""}
      </p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button className="btn btn-ghost" type="button" onClick={onClose}>
          Cancel
        </button>
        {!confirming ? (
          <button
            className="btn btn-primary"
            type="button"
            data-testid="iec-bulk-review"
            disabled={Boolean(check.error) || !preview || preview.count === 0}
            onClick={() => setConfirming(true)}
          >
            Review and confirm
          </button>
        ) : (
          <button
            className="btn btn-primary"
            type="button"
            data-testid="iec-bulk-confirm"
            disabled={busy}
            onClick={() => {
              if (!unlocked) {
                onNeedUnlock();
                setError("Unlock with the team passcode, then confirm.");
                return;
              }
              setBusy(true);
              setError("");
              void send(message)
                .then(onClose)
                .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "The texts didn't send."))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "Sending…" : `Confirm send to ${preview?.count ?? 0}`}
          </button>
        )}
      </div>
    </div>
  );
}
