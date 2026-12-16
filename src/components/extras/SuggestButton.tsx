"use client";
// Small "Suggest a change / flag" action. Drop it next to an extra, the sign-up bonus, a benefit row or a community offer.
import { useState } from "react";
import { Flag } from "lucide-react";
import SuggestSheet from "./SuggestSheet";
import type { SuggestKind, SuggestTarget } from "./types";

export default function SuggestButton({
  targetType,
  targetId,
  label,
  defaultKind,
  className = "btn btn-ghost btn-sm",
  text = "Suggest a change / flag",
}: {
  targetType: SuggestTarget;
  targetId: number | null;
  /** what is being flagged, for the sheet header and the accessible name */
  label: string;
  defaultKind?: SuggestKind;
  className?: string;
  text?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={`${text}: ${label}`}>
        <Flag size={13} aria-hidden /> {text}
      </button>
      {open && <SuggestSheet open onClose={() => setOpen(false)} targetType={targetType} targetId={targetId} label={label} defaultKind={defaultKind} />}
    </>
  );
}
