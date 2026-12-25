"use client";

import { useEffect, useState } from "react";
import { checkOne } from "@/lib/masar";
import type { MasarStatus, Student } from "@/lib/students";

const LOOK: Record<MasarStatus, { text: string; className: string }> = {
  open: { text: "Registered in Masar: don't call", className: "bg-red-600 text-white" },
  closed: { text: "Closed in Masar", className: "bg-amber-100 text-amber-800" },
  none: { text: "Not in Masar", className: "bg-slate-100 text-slate-600" },
};

export function MasarBadge({
  status,
  applications,
}: {
  status?: MasarStatus | null;
  applications?: number | null;
}) {
  const look = status ? LOOK[status] : null;
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
        look?.className ?? "border border-dashed border-slate-300 text-slate-500"
      }`}
    >
      {look?.text ?? "Masar: not checked"}
      {status && status !== "none" && applications != null &&
        ` · ${applications === 0 ? "no applications" : applications === 1 ? "1 application" : `${applications} applications`}`}
    </span>
  );
}

const FRESH_MS = 12 * 60 * 60 * 1000;

// On a profile: asks the main website again when the last answer is old, so the
// caller sees today's status before calling.
export function LiveMasarStatus({ student }: { student: Student }) {
  const [live, setLive] = useState<{
    id: string;
    status: MasarStatus | null;
    applications: number | null;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const { id, masarCheckedAt } = student;

  useEffect(() => {
    if (masarCheckedAt && Date.now() - Date.parse(masarCheckedAt) < FRESH_MS) return;
    let active = true;
    checkOne(id)
      .then((r) => active && (setLive({ id, status: r.status, applications: r.applications }), setFailed(false)))
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [id, masarCheckedAt]);

  return (
    <span className="mt-1 flex flex-wrap items-center gap-2">
      <MasarBadge
        status={live?.id === id ? live.status : student.masarStatus}
        applications={live?.id === id ? live.applications : student.masarApplications}
      />
      {failed && (
        <span className="text-xs text-slate-500">Could not check with Masar just now.</span>
      )}
    </span>
  );
}
