"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { uid } from "@/lib/uid";
import { fromRow, rememberStudents, type Row, type Student } from "@/lib/students";

// The filter/search/paging state that drives a server-side query.
export type SearchParams = {
  search: string;
  assignMode: "any" | "unassigned" | "employee";
  assigned: string | null; // employee id when assignMode = "employee"
  school: string | null;
  major: string | null;
  country: string | null;
  gender: string | null;
  tag: string | null;
  masar: string | null; // open | open_apps | open_no_apps | closed | none | unchecked
  yesno: Record<string, string>; // questionId -> "true" | "false"
  multi: Record<string, string>; // questionId -> option
  cardB: string | null;
  cardD: string | null;
  admin: boolean;
  userId: string;
  page: number;
  pageSize: number;
};

function rpcArgs(p: SearchParams) {
  return {
    p_search: p.search.trim(),
    p_assigned_mode: p.assignMode,
    p_assigned: p.assignMode === "employee" ? p.assigned : null,
    p_school: p.school,
    p_major: p.major,
    p_country: p.country,
    p_gender: p.gender,
    p_tag: p.tag,
    p_masar: p.masar,
    p_yesno: p.yesno,
    p_multi: p.multi,
    p_card_b: p.cardB,
    p_card_d: p.cardD,
    p_admin: p.admin,
    p_user: p.userId,
  };
}

type SearchRow = { data: Row; is_duplicate: boolean; total: number };
type Result = { rows: Student[]; dupIds: Set<string>; total: number };

// Pages already loaded in this tab: shown at once, then refreshed.
const pages = new Map<string, Result>();
const keyOf = (p: SearchParams) => JSON.stringify(p);

async function fetchPage(p: SearchParams): Promise<Result | null> {
  const { data, error } = await supabase.rpc("search_students", {
    ...rpcArgs(p),
    p_limit: p.pageSize,
    p_offset: (p.page - 1) * p.pageSize,
  });
  if (error) return null;
  const list = (data ?? []) as SearchRow[];
  const result = {
    rows: list.map((r) => fromRow(r.data)),
    dupIds: new Set(list.filter((r) => r.is_duplicate).map((r) => r.data.id)),
    total: Number(list[0]?.total ?? 0),
  };
  if (pages.size > 60) pages.clear();
  pages.set(keyOf(p), result);
  rememberStudents(result.rows);
  return result;
}

// Run up to 5 requests at a time over a long list; the first error stops it.
async function inChunks<T>(
  list: T[],
  size: number,
  work: (chunk: T[], start: number) => PromiseLike<{ error: { message: string } | null }>,
  onDone?: (count: number) => void
) {
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < list.length) {
      const start = next;
      next += size;
      const chunk = list.slice(start, start + size);
      const { error } = await work(chunk, start);
      if (error) {
        next = list.length;
        throw new Error(error.message);
      }
      done += chunk.length;
      onDone?.(done);
    }
  };
  const results = await Promise.allSettled(Array.from({ length: 5 }, worker));
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw new Error(`${(failed.reason as Error).message} (${done} of ${list.length} done)`);
}

// Fetches one page of students from the database (server-side filter/sort/page).
export function useStudentSearch(params: SearchParams) {
  const [rows, setRows] = useState<Student[]>([]);
  const [dupIds, setDupIds] = useState<Set<string>>(new Set());
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const reqId = useRef(0);
  const refetchRef = useRef<() => void>(() => {});

  const key = JSON.stringify(params);

  const refetch = useCallback(async () => {
    const my = ++reqId.current;
    setLoading(true);
    const show = (r: Result) => {
      setRows(r.rows);
      setDupIds(r.dupIds);
      setTotal(r.total);
      setLoading(false);
    };
    const known = pages.get(key);
    if (known) show(known);
    const result = await fetchPage(params);
    if (my !== reqId.current) return;
    if (!result) {
      setLoading(false);
      return;
    }
    show(result);
    // Get the next page ready so "Next" is instant.
    if (params.page * params.pageSize < result.total)
      void fetchPage({ ...params, page: params.page + 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Re-fetch whenever the query (filters/search/page) changes.
  useEffect(() => {
    refetch();
  }, [refetch]);

  // Keep a ref to the latest refetch so the subscription (created once) always
  // reloads the current page.
  useEffect(() => {
    refetchRef.current = refetch;
  }, [refetch]);

  // Live updates: reload the current page when students change (debounced so a
  // bulk change fires one reload, not one per row). Subscribes once.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`students-search-${uid()}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "students" },
        () => {
          if (t) clearTimeout(t);
          t = setTimeout(() => {
            pages.clear();
            refetchRef.current();
          }, 1500);
        }
      )
      .subscribe();
    return () => {
      if (t) clearTimeout(t);
      supabase.removeChannel(channel);
    };
  }, []);

  // All matching ids across every page (for "select all").
  const allMatchingIds = useCallback(async () => {
    // The server returns at most 1000 rows per request.
    const ids: string[] = [];
    for (;;) {
      const { data, error } = await supabase
        .rpc("search_student_ids", rpcArgs(params))
        .range(ids.length, ids.length + 999);
      if (error) throw new Error(error.message);
      ids.push(...((data ?? []) as string[]));
      if ((data ?? []).length < 1000) return ids;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { rows, dupIds, total, loading, refetch, allMatchingIds };
}

// Distinct schools + list tags for the filter dropdowns.
export function useStudentFacets(admin: boolean, userId: string) {
  const [schools, setSchools] = useState<string[]>([]);
  const [majors, setMajors] = useState<string[]>([]);
  const [countries, setCountries] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await supabase.rpc("student_facets", {
        p_admin: admin,
        p_user: userId,
      });
      if (!active || !data) return;
      setSchools((data.schools ?? []) as string[]);
      setMajors((data.majors ?? []) as string[]);
      setCountries((data.countries ?? []) as string[]);
      setTags((data.tags ?? []) as string[]);
    })();
    return () => {
      active = false;
    };
  }, [admin, userId, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { schools, majors, countries, tags, reload };
}

// Direct DB mutations (no local list; the caller refetches the page after).
export function useStudentMutations() {
  const addStudent = useCallback(
    async (data: {
      name: string;
      phone: string;
      school?: string;
      assignedTo: string;
      gender?: string;
      withMasar?: boolean;
      masarEmployee?: string;
    }) => {
      const { error } = await supabase.from("students").insert({
        name: data.name,
        phone: data.phone,
        school: data.school ?? "",
        assigned_to: data.assignedTo || null,
        gender: data.gender ?? "N/A",
        with_masar: data.withMasar ?? false,
        masar_employee: data.withMasar ? data.masarEmployee ?? "" : "",
      });
      if (error) throw new Error(error.message);
    },
    []
  );

  const addStudentsBulk = useCallback(
    async (
      list: {
        name: string;
        phone: string;
        school?: string;
        assignedTo: string;
        tag?: string;
        gender?: string;
        studentNumber?: string;
        phone2?: string;
        acceptedCountry?: string;
        major?: string;
        withMasar?: boolean;
        masarEmployee?: string;
      }[],
      onProgress?: (done: number) => void
    ) => {
      // One millisecond apart, so the list keeps the file's order and
      // Next/Previous on a profile never skips anyone.
      const now = Date.now();
      await inChunks(
        list,
        500,
        (chunk, start) =>
          supabase.from("students").insert(
            chunk.map((d, i) => ({
              name: d.name,
              phone: d.phone,
              school: d.school ?? "",
              assigned_to: d.assignedTo || null,
              tag: d.tag ?? null,
              gender: d.gender ?? "N/A",
              student_number: d.studentNumber ?? null,
              phone2: d.phone2 ?? "",
              accepted_country: d.acceptedCountry ?? "",
              major: d.major ?? "",
              with_masar: d.withMasar ?? false,
              masar_employee: d.withMasar ? d.masarEmployee ?? "" : "",
              created_at: new Date(now + start + i).toISOString(),
            }))
          ),
        onProgress
      );
    },
    []
  );

  const remove = useCallback(async (id: string) => {
    await supabase.from("students").delete().eq("id", id);
  }, []);

  const removeMany = useCallback(async (ids: string[]) => {
    await inChunks(ids, 200, (c) => supabase.from("students").delete().in("id", c));
  }, []);

  const assignMany = useCallback(async (ids: string[], staffId: string) => {
    await inChunks(ids, 200, (c) =>
      supabase.from("students").update({ assigned_to: staffId || null }).in("id", c)
    );
  }, []);

  const update = useCallback(
    async (id: string, patch: Record<string, unknown>) => {
      await supabase.from("students").update(patch).eq("id", id);
    },
    []
  );

  return {
    addStudent,
    addStudentsBulk,
    remove,
    removeMany,
    assignMany,
    update,
  };
}
