"use client";

import { useState } from "react";
import { sendToMasar } from "@/lib/masar";

// Sends the student to the main Masar website. Lists refresh by themselves when
// the student is marked as sent.
export function SendToMasarButton({
  studentId,
  onSent,
  className = "",
}: {
  studentId: string;
  onSent?: () => void;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send() {
    setBusy(true);
    setError("");
    try {
      await sendToMasar(studentId);
      onSent?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={send}
        disabled={busy}
        className={`bg-blue-800 font-semibold text-white transition-colors hover:bg-blue-900 disabled:opacity-60 ${className}`}
      >
        {busy ? "Sending…" : "Send to Masar"}
      </button>
      {error && (
        <span role="alert" className="max-w-56 text-xs text-red-600">
          {error}
        </span>
      )}
    </span>
  );
}
