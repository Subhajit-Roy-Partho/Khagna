"use client";
import { useState } from "react";
import Sheet from "./Sheet";

/** Confirm sheet. With `typed` the user must type that word before the button enables. */
export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  typed,
  busy = false,
  error = "",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  typed?: string;
  busy?: boolean;
  error?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const ready = !typed || text === typed;
  return (
    <Sheet
      open={open}
      onClose={() => {
        setText("");
        onCancel();
      }}
      title={title}
      size="sm"
      dismissible={!busy}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setText(""); onCancel(); }}>Cancel</button>
          <button
            type="button"
            className="btn bg-red-600 text-white hover:bg-red-700"
            disabled={!ready || busy}
            onClick={onConfirm}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      }
    >
      <p className="text-sm text-ink-soft">{message}</p>
      {typed && (
        <label className="mt-4 block">
          <span className="field-label">Type {typed} to confirm</span>
          <input
            className="input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            aria-label={`Type ${typed} to confirm`}
          />
        </label>
      )}
      {error && <p role="alert" className="notice notice-error mt-3">{error}</p>}
    </Sheet>
  );
}
