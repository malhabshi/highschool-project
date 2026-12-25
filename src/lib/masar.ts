"use client";

import { supabase } from "@/lib/supabase";
import type { MasarStatus } from "@/lib/students";

export type MasarMatch = {
  id: string;
  name: string;
  phone: string;
  school: string;
  assignedTo: string;
  sentAt: string | null;
};

async function post<T>(path: string, body: unknown): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const res = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session?.access_token ?? ""}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error || "Something went wrong. Please try again.");
  return data as T;
}

export const sendToMasar = (studentId: string) =>
  post<{ sentAt: string; created: boolean }>("/api/masar/send", { studentId });

export const checkOne = (studentId: string) =>
  post<{ status: MasarStatus | null; hasApplications: boolean | null }>("/api/masar/check", { studentId });

type CheckPage = {
  total: number;
  pageSize: number;
  checked: number;
  closed: number;
  matches: MasarMatch[];
};

// Asks the main website about every visible student, one request at a time.
export async function checkMasar(onProgress: (checked: number, total: number) => void) {
  const matches: MasarMatch[] = [];
  let checked = 0;
  let closed = 0;
  for (let page = 0; ; page++) {
    const r = await post<CheckPage>("/api/masar/check", { page });
    matches.push(...r.matches);
    checked += r.checked;
    closed += r.closed;
    onProgress(checked, r.total);
    if (!r.checked || (page + 1) * r.pageSize >= r.total)
      return { matches, checked, closed };
  }
}

// Hide students that are already open on the main website (or show them again).
export async function setMasarHidden(ids: string[], hidden: boolean) {
  const value = hidden ? new Date().toISOString() : null;
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await supabase
      .from("students")
      .update({ masar_hidden_at: value })
      .in("id", ids.slice(i, i + 100));
    if (error) throw new Error(error.message);
  }
}
