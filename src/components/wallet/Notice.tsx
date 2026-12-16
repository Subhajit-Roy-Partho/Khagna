"use client";
import { useCallback, useRef, useState } from "react";
import { AlertTriangle, Check, X } from "lucide-react";

export type NoticeState = { kind: "ok" | "error"; text: string } | null;

/** Small success/error banner state. Success messages clear themselves after 4 s. */
export function useNotice() {
  const [notice, setNotice] = useState<NoticeState>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setNotice(null);
  }, []);
  const show = useCallback((kind: "ok" | "error", text: string) => {
    if (timer.current) clearTimeout(timer.current);
    setNotice({ kind, text });
    if (kind === "ok") timer.current = setTimeout(() => setNotice(null), 4000);
  }, []);
  return { notice, show, clear };
}

export function NoticeBar({ notice, onClose }: { notice: NoticeState; onClose?: () => void }) {
  if (!notice) return null;
  const err = notice.kind === "error";
  return (
    <div
      role={err ? "alert" : "status"}
      className={`notice ${err ? "notice-error" : "notice-info"} flex items-start gap-2`}
    >
      {err ? <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> : <Check size={16} className="mt-0.5 shrink-0" aria-hidden />}
      <p className="min-w-0 flex-1 break-words">{notice.text}</p>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Dismiss" className="-m-2 grid grid-cols-[minmax(0,1fr)] h-10 w-10 shrink-0 place-items-center rounded-lg opacity-70 hover:opacity-100">
          <X size={15} aria-hidden />
        </button>
      )}
    </div>
  );
}
