"use client";

import { useCallback, useEffect, useState } from "react";
import { useRole } from "@/components/role-context";
import { checkMasar, setMasarHidden, type MasarMatch } from "@/lib/masar";
import { supabase } from "@/lib/supabase";
import { nameOf, useUsers } from "@/lib/users";

type Hidden = { id: string; name: string; phone: string; assigned_to: string | null };

const message = (e: unknown) =>
  e instanceof Error ? e.message : "Something went wrong.";

export function MasarCheck() {
  const { role } = useRole();
  const { users } = useUsers();
  const [matches, setMatches] = useState<MasarMatch[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Hidden[]>([]);
  const [hiddenTotal, setHiddenTotal] = useState(0);
  const [checked, setChecked] = useState(0);
  const [total, setTotal] = useState(0);
  const [closed, setClosed] = useState(0);
  const [busy, setBusy] = useState<"check" | "save" | null>(null);
  const [error, setError] = useState("");

  const loadHidden = useCallback(async () => {
    const { data, count } = await supabase
      .from("students")
      .select("id, name, phone, assigned_to", { count: "exact" })
      .not("masar_hidden_at", "is", null)
      .order("masar_hidden_at", { ascending: false })
      .limit(500);
    setHidden((data ?? []) as Hidden[]);
    setHiddenTotal(count ?? 0);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (role === "admin") loadHidden();
  }, [role, loadHidden]);

  if (role !== "admin") return <p className="text-slate-500">Admins only.</p>;

  async function run() {
    setBusy("check");
    setError("");
    setMatches(null);
    setSelected(new Set());
    setChecked(0);
    try {
      const r = await checkMasar((n, of) => {
        setChecked(n);
        setTotal(of);
      });
      setMatches(r.matches);
      setClosed(r.closed);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  }

  async function change(ids: string[], hide: boolean) {
    setBusy("save");
    setError("");
    try {
      await setMasarHidden(ids, hide);
      if (hide) {
        setMatches((prev) => prev?.filter((m) => !ids.includes(m.id)) ?? null);
        setSelected(new Set());
      }
    } catch (e) {
      setError(message(e));
    } finally {
      await loadHidden();
      setBusy(null);
    }
  }

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const allSelected = !!matches?.length && selected.size === matches.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={run}
          disabled={!!busy}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {busy === "check" ? `Checking… ${checked} of ${total}` : "Check now"}
        </button>
        <span className="text-sm text-slate-500">
          Checking updates each student&apos;s Masar status. You choose who to hide.
        </span>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {matches && (
        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <label className="flex items-center gap-2 font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={allSelected}
                disabled={!matches.length}
                onChange={() =>
                  setSelected(allSelected ? new Set() : new Set(matches.map((m) => m.id)))
                }
              />
              Registered and open: {matches.length} · Closed: {closed} · Checked: {checked}
            </label>
            <button
              onClick={() => {
                if (confirm(`Hide ${selected.size} students from everyone's lists?`))
                  change([...selected], true);
              }}
              disabled={!selected.size || !!busy}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              Hide selected ({selected.size})
            </button>
          </div>
          <ul className="max-h-[32rem] divide-y divide-slate-100 overflow-y-auto">
            {matches.map((m) => (
              <li key={m.id}>
                <label className="flex cursor-pointer flex-wrap items-center gap-3 px-4 py-2 text-sm hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={selected.has(m.id)}
                    onChange={() => toggle(m.id)}
                  />
                  <span className="font-medium text-slate-800">{m.name}</span>
                  <span className="text-slate-500">{m.phone}</span>
                  <span className="text-slate-500">{nameOf(users, m.assignedTo)}</span>
                  {m.sentAt && (
                    <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-700">
                      Marked sent
                    </span>
                  )}
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <h2 className="border-b border-slate-200 p-4 font-semibold text-slate-800">
          Hidden students: {hiddenTotal}
          {hiddenTotal > hidden.length && ` (showing the latest ${hidden.length})`}
        </h2>
        <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
          {hidden.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
              <span className="font-medium text-slate-800">{h.name}</span>
              <span className="text-slate-500">{h.phone}</span>
              <span className="text-slate-500">{nameOf(users, h.assigned_to ?? "")}</span>
              <button
                onClick={() => change([h.id], false)}
                disabled={!!busy}
                className="ml-auto rounded-md border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50"
              >
                Show again
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
