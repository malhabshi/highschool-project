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
  post<{ status: MasarStatus | null; applications: number | null }>("/api/masar/check", { studentId });

type CheckPage = {
  total: number;
  pageSize: number;
  checked: number;
  closed: number;
  matches: MasarMatch[];
};

// Asks the main website about every visible student, 4 pages at a time.
export async function checkMasar(onProgress: (checked: number, total: number) => void) {
  const all: MasarMatch[] = [];
  let checked = 0;
  let closed = 0;
  let total = 0;
  const run = async (page: number) => {
    const r = await post<CheckPage>("/api/masar/check", { page });
    all.push(...r.matches);
    checked += r.checked;
    closed += r.closed;
    total = r.total;
    onProgress(checked, total);
    return r;
  };
  const first = await run(0);
  const pages = Math.ceil(first.total / first.pageSize);
  let next = 1;
  let stop = false;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (next < pages && !stop) {
        try {
          await run(next++);
        } catch (e) {
          stop = true;
          throw e;
        }
      }
    })
  );
  return { matches: all, checked, closed };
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
