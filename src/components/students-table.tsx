"use client";

import { SendToMasarButton } from "@/components/send-to-masar";
import { MasarBadge } from "@/components/masar-status";
import { checkMasar } from "@/lib/masar";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRole } from "@/components/role-context";
import {
  useStudentSearch,
  useStudentFacets,
  useStudentMutations,
  type SearchParams,
} from "@/lib/students-search";
import { useQuestions } from "@/lib/questions";
import { useUsers, nameOf } from "@/lib/users";
import { telHref } from "@/lib/phone";

// Format an ISO timestamp in Kuwait local time.
function fmtKuwait(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    timeZone: "Asia/Kuwait",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const PAGE_SIZE = 50;

// The page and filters stay as they were when you come back from a profile.
const START = {
  userId: "",
  search: "",
  assignFilter: "any",
  schoolFilter: "any",
  majorFilter: "any",
  countryFilter: "any",
  genderFilter: "any",
  listFilter: "any",
  masarFilter: "any",
  filters: {} as Record<string, string>,
  page: 1,
};
let lastView = START;

export function StudentsTable() {
  const { user, role } = useRole();
  const isAdmin = role === "admin";
  const { users } = useUsers();
  const employees = users.filter((u) => u.role === "employee");
  const { questions } = useQuestions();
  const cardB = questions[1]?.id ?? null; // the "B" question
  const cardD = questions[3]?.id ?? null; // the "D" question

  const mutations = useStudentMutations();

  // Filter state.
  const [start] = useState(() => (lastView.userId === user.id ? lastView : START));
  const [searchInput, setSearchInput] = useState(start.search);
  const [search, setSearch] = useState(start.search); // debounced
  const [assignFilter, setAssignFilter] = useState(start.assignFilter);
  const [schoolFilter, setSchoolFilter] = useState(start.schoolFilter);
  const [majorFilter, setMajorFilter] = useState(start.majorFilter);
  const [countryFilter, setCountryFilter] = useState(start.countryFilter);
  const [genderFilter, setGenderFilter] = useState(start.genderFilter);
  const [listFilter, setListFilter] = useState(start.listFilter);
  const [masarFilter, setMasarFilter] = useState(start.masarFilter);
  const [filters, setFilters] = useState<Record<string, string>>(start.filters);
  const setFilter = (id: string, v: string) =>
    setFilters((prev) => ({ ...prev, [id]: v }));

  const [page, setPage] = useState(start.page);
  const [working, setWorking] = useState("");
  const [actionError, setActionError] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [assignTarget, setAssignTarget] = useState("");
  const [adding, setAdding] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);

  // Debounce the search box (don't hit the server on every keystroke).
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Reset to page 1 when a filter/search changes.
  const filterKey = JSON.stringify([
    assignFilter,
    schoolFilter,
    majorFilter,
    countryFilter,
    genderFilter,
    listFilter,
    masarFilter,
    search,
    filters,
  ]);
  const [pageFor, setPageFor] = useState(filterKey);
  if (pageFor !== filterKey) {
    setPageFor(filterKey);
    setPage(1);
  }

  useEffect(() => {
    lastView = {
      userId: user.id,
      search,
      assignFilter,
      schoolFilter,
      majorFilter,
      countryFilter,
      genderFilter,
      listFilter,
      masarFilter,
      filters,
      page,
    };
  });

  // Translate the question filters into the yes/no + multi maps the server wants.
  const yesno: Record<string, string> = {};
  const multi: Record<string, string> = {};
  for (const q of questions) {
    const f = filters[q.id] ?? "any";
    if (f === "any") continue;
    if (q.type === "yesno") yesno[q.id] = f === "yes" ? "true" : "false";
    else multi[q.id] = f;
  }

  const params: SearchParams = {
    search,
    assignMode:
      assignFilter === "any"
        ? "any"
        : assignFilter === "unassigned"
          ? "unassigned"
          : "employee",
    assigned:
      assignFilter !== "any" && assignFilter !== "unassigned"
        ? assignFilter
        : null,
    school: schoolFilter === "any" ? null : schoolFilter,
    major: majorFilter === "any" ? null : majorFilter,
    country: countryFilter === "any" ? null : countryFilter,
    gender: genderFilter === "any" ? null : genderFilter,
    tag: listFilter === "any" ? null : listFilter,
    masar: masarFilter === "any" ? null : masarFilter,
    yesno,
    multi,
    cardB,
    cardD,
    admin: isAdmin,
    userId: user.id,
    page,
    pageSize: PAGE_SIZE,
  };

  const { rows, dupIds, total, loading, refetch, allMatchingIds } =
    useStudentSearch(params);
  const { schools, majors, countries, tags, reload } = useStudentFacets(
    isAdmin,
    user.id
  );

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(page, totalPages);

  const isCardBYes = (s: { answers?: Record<string, unknown> }) =>
    !!cardB && s.answers?.[cardB] === true;
  const isImportant = (s: {
    answers?: Record<string, unknown>;
    sentToMasarAt?: string | null;
  }) =>
    isAdmin &&
    !s.sentToMasarAt &&
    isCardBYes(s) &&
    !!cardD &&
    s.answers?.[cardD] === true;

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Select / deselect only the rows on the current page.
  function toggleAll() {
    const pageIds = rows.map((r) => r.id);
    const allOnPage =
      pageIds.length > 0 && pageIds.every((id) => selected.has(id));
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOnPage) pageIds.forEach((id) => next.delete(id));
      else pageIds.forEach((id) => next.add(id));
      return next;
    });
  }

  // Long actions show that they are running, and say so when they fail.
  async function act(label: string, work: () => Promise<void>) {
    setWorking(label);
    setActionError("");
    try {
      await work();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setWorking("");
      refetch();
    }
  }

  const selectAllMatching = () =>
    act("Selecting…", async () => setSelected(new Set(await allMatchingIds())));

  async function deleteSelected() {
    const ids = [...selected];
    if (ids.length === 0) return;
    if (confirm(`Delete ${ids.length} selected profile(s)?`)) {
      await act("Deleting…", async () => {
        await mutations.removeMany(ids);
        setSelected(new Set());
      });
    }
  }

  async function assignSelected() {
    const ids = [...selected];
    if (ids.length === 0 || !assignTarget) return;
    await act("Assigning…", async () => {
      await mutations.assignMany(ids, assignTarget);
      setSelected(new Set());
      setAssignTarget("");
    });
  }

  async function unassignSelected() {
    const ids = [...selected];
    if (ids.length === 0) return;
    if (confirm(`Unassign ${ids.length} selected profile(s)?`)) {
      await act("Unassigning…", async () => {
        await mutations.assignMany(ids, "");
        setSelected(new Set());
      });
    }
  }

  const allSelected =
    rows.length > 0 && rows.every((r) => selected.has(r.id));

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
        <h2 className="text-lg font-semibold text-slate-800">
          {isAdmin ? "All Students" : "My Students"}
        </h2>
        {isAdmin && selected.size > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={assignTarget}
              onChange={(e) => setAssignTarget(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700"
            >
              <option value="">Assign to…</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
            <button
              onClick={assignSelected}
              disabled={!assignTarget || !!working}
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              Assign ({selected.size})
            </button>
            <button
              onClick={unassignSelected}
              disabled={!!working}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              Unassign ({selected.size})
            </button>
            <button
              onClick={deleteSelected}
              disabled={!!working}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-red-700"
            >
              Delete selected ({selected.size})
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <span className="text-sm text-slate-500">{total} total</span>
            {isAdmin && (
              <>
                <button
                  onClick={() => setBulkOpen(true)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                  Bulk upload
                </button>
                <button
                  onClick={() => setAdding(true)}
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-blue-700"
                >
                  + Add student
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {isAdmin && (selected.size > 0 || working || actionError) && (
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-blue-50 px-5 py-2 text-sm">
          {working ? (
            <span>{working}</span>
          ) : (
            selected.size > 0 && (
              <>
                <span>{selected.size} selected</span>
                {selected.size < total && (
                  <button onClick={selectAllMatching} className="font-medium text-blue-700 underline">
                    Select all {total} that match the filters
                  </button>
                )}
                <button onClick={() => setSelected(new Set())} className="text-blue-700 underline">
                  Clear
                </button>
              </>
            )
          )}
          {actionError && (
            <span role="alert" className="text-red-700">
              {actionError}
            </span>
          )}
        </div>
      )}

      {/* Add-student form (admin) */}
      {isAdmin && adding && (
        <AddStudentForm
          employees={employees}
          onCancel={() => setAdding(false)}
          onAdd={async (data) => {
            await mutations.addStudent(data);
            setAdding(false);
            refetch();
          }}
        />
      )}

      {/* Bulk upload (admin) */}
      {isAdmin && bulkOpen && (
        <BulkUploadPanel
          onCancel={() => setBulkOpen(false)}
          onImport={async (list, onProgress) => {
            try {
              await mutations.addStudentsBulk(list, onProgress);
            } finally {
              refetch();
              reload();
            }
          }}
          onChecked={refetch}
        />
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-4 border-b border-slate-200 px-5 py-3">
        <input
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="🔍 Search name or phone…"
          className="min-w-[14rem] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-blue-500"
        />
        <span className="text-xs font-medium uppercase text-slate-400">
          Filters
        </span>
        {isAdmin && (
          <FilterSelect
            label="Employee"
            value={assignFilter}
            onChange={setAssignFilter}
            options={[
              { v: "any", l: "Any" },
              { v: "unassigned", l: "Unassigned" },
              ...employees.map((e) => ({ v: e.id, l: e.name })),
            ]}
          />
        )}
        <FilterSelect
          label="School"
          value={schoolFilter}
          onChange={setSchoolFilter}
          options={[
            { v: "any", l: "Any" },
            ...schools.map((sc) => ({ v: sc, l: sc })),
          ]}
        />
        <FilterSelect
          label="Major"
          value={majorFilter}
          onChange={setMajorFilter}
          options={[
            { v: "any", l: "Any" },
            ...majors.map((m) => ({ v: m, l: m })),
          ]}
        />
        <FilterSelect
          label="Accepted in"
          value={countryFilter}
          onChange={setCountryFilter}
          options={[
            { v: "any", l: "Any" },
            ...countries.map((c) => ({ v: c, l: c })),
          ]}
        />
        <FilterSelect
          label="Gender"
          value={genderFilter}
          onChange={setGenderFilter}
          options={[
            { v: "any", l: "Any" },
            { v: "M", l: "M" },
            { v: "F", l: "F" },
            { v: "N/A", l: "N/A" },
          ]}
        />
        <FilterSelect
          label="List name"
          value={listFilter}
          onChange={setListFilter}
          options={[
            { v: "any", l: "Any" },
            ...tags.map((t) => ({ v: t, l: t })),
          ]}
        />
        <FilterSelect
          label="Main Masar website"
          value={masarFilter}
          onChange={setMasarFilter}
          options={[
            { v: "any", l: "Any" },
            { v: "none", l: "Not in Masar" },
            { v: "open", l: "Registered (all open)" },
            { v: "open_apps", l: "Registered, has applications" },
            { v: "open_no_apps", l: "Registered, no applications" },
            { v: "closed", l: "Closed" },
            { v: "unchecked", l: "Not checked yet" },
          ]}
        />
        {questions.map((q) => (
          <FilterSelect
            key={q.id}
            label={q.label}
            value={filters[q.id] ?? "any"}
            onChange={(v) => setFilter(q.id, v)}
            options={
              q.type === "yesno"
                ? [
                    { v: "any", l: "Any" },
                    { v: "yes", l: "Yes" },
                    { v: "no", l: "No" },
                  ]
                : [
                    { v: "any", l: "Any" },
                    ...(q.options ?? []).map((o) => ({ v: o, l: o })),
                  ]
            }
          />
        ))}
      </div>

      {loading && rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-slate-500">
          No students match.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead className="text-xs uppercase text-slate-500">
              <tr className="border-b border-slate-100">
                {isAdmin && (
                  <th className="px-5 py-3">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      aria-label="Select all"
                    />
                  </th>
                )}
                <th className="px-5 py-3 font-medium">Student</th>
                <th className="px-5 py-3 font-medium">Phone</th>
                <th className="px-5 py-3 font-medium">School</th>
                <th className="px-5 py-3 font-medium">Accepted in</th>
                <th className="px-5 py-3 font-medium">Major</th>
                {isAdmin && (
                  <th className="px-5 py-3 font-medium">Assigned To</th>
                )}
                <th className="px-5 py-3 font-medium">Status</th>
                {isAdmin && (
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const isDuplicate = dupIds.has(s.id);
                return (
                  <tr
                    key={s.id}
                    className="border-b border-slate-50 last:border-0 hover:bg-slate-50"
                  >
                    {isAdmin && (
                      <td className="px-5 py-3">
                        <input
                          type="checkbox"
                          checked={selected.has(s.id)}
                          onChange={() => toggleOne(s.id)}
                          aria-label={`Select ${s.name}`}
                        />
                      </td>
                    )}
                    <td className="px-5 py-3">
                      {s.tag && (
                        <div className="mb-1">
                          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                            {s.tag}
                          </span>
                        </div>
                      )}
                      <span className="flex items-center gap-1.5">
                        <Link
                          href={`/student/${s.id}`}
                          className="font-medium text-blue-600 hover:underline"
                        >
                          {s.name}
                        </Link>
                        {isCardBYes(s) && (
                          <span
                            title="Answered Yes to question B"
                            className="text-green-600"
                          >
                            ✓
                          </span>
                        )}
                        {isImportant(s) && (
                          <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">
                            Important
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <a
                        href={telHref(s.phone)}
                        className="text-blue-600 hover:underline"
                      >
                        {s.phone}
                      </a>
                    </td>
                    <td className="px-5 py-3 text-slate-600">
                      {s.school || "—"}
                    </td>
                    <td className="px-5 py-3 text-slate-600">
                      {s.acceptedCountry || "—"}
                    </td>
                    <td className="px-5 py-3 text-slate-600">
                      {s.major || "—"}
                    </td>
                    {isAdmin && (
                      <td className="px-5 py-3 text-slate-600">
                        {s.assignedTo ? (
                          nameOf(users, s.assignedTo)
                        ) : (
                          <span className="text-amber-600">Unassigned</span>
                        )}
                      </td>
                    )}
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <MasarBadge status={s.masarStatus} hasApplications={s.masarHasApplications} />
                        {isDuplicate && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                            Duplicated profile
                          </span>
                        )}
                        {s.deletionRequested && (
                          <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-700">
                            Deletion requested
                          </span>
                        )}
                        {isCardBYes(s) &&
                          (s.sentToMasarAt ? (
                            <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">
                              Sent to Masar · {fmtKuwait(s.sentToMasarAt)}
                              {s.sentToMasarBy && ` · by ${s.sentToMasarBy}`}
                            </span>
                          ) : (
                            <SendToMasarButton
                              studentId={s.id}
                              onSent={refetch}
                              className="rounded-md px-2 py-0.5 text-xs"
                            />
                          ))}
                      </div>
                    </td>
                    {isAdmin && (
                      <td className="px-5 py-3 text-right">
                        <button
                          onClick={async () => {
                            if (confirm(`Delete ${s.name}'s profile?`)) {
                              await mutations.remove(s.id);
                              refetch();
                            }
                          }}
                          className="rounded-md border border-red-300 bg-white px-2 py-1 text-xs font-medium text-red-600 transition-colors hover:bg-red-600 hover:text-white"
                        >
                          Delete
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {total > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 text-sm">
          <span className="text-slate-500">
            Showing {(current - 1) * PAGE_SIZE + 1}–
            {Math.min(current * PAGE_SIZE, total)} of {total}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage(1)}
              disabled={current === 1}
              className="hidden rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-300 sm:inline-flex"
            >
              « First
            </button>
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={current === 1}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-300"
            >
              ‹ Prev
            </button>
            <span className="px-1 text-slate-600">
              Page {current} of {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={current === totalPages}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-300"
            >
              Next ›
            </button>
            <button
              onClick={() => setPage(totalPages)}
              disabled={current === totalPages}
              className="hidden rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-300 sm:inline-flex"
            >
              Last »
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Minimal CSV parser that handles quoted fields and commas inside quotes.
function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") field += c;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

type BulkRow = {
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
};

// Normalize a free-text gender cell to "M" | "F" | "N/A".
function normGender(raw: string) {
  const v = raw.trim().toUpperCase();
  if (v === "M" || v === "MALE") return "M";
  if (v === "F" || v === "FEMALE") return "F";
  return "N/A";
}

// Normalize a phone cell: keep digits only and strip the Kuwait country code.
function normPhone(raw: string) {
  let p = (raw ?? "").replace(/\D/g, "");
  if (p.startsWith("00965")) p = p.slice(5);
  else if (p.startsWith("965") && p.length > 8) p = p.slice(3);
  return p;
}

function BulkUploadPanel({
  onImport,
  onChecked,
  onCancel,
}: {
  onImport: (list: BulkRow[], onProgress: (done: number) => void) => Promise<void>;
  onChecked: () => void;
  onCancel: () => void;
}) {
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [tag, setTag] = useState("");

  function downloadTemplate() {
    const content =
      "Name,Phone,Phone 2,School,Gender,Student Number,Accepted Country,Major,With MASAR,MASAR Employee\n" +
      "Example Student,90001234,90005678,Example School,M,2024001,UK,Engineering,MASAR,Ahmad Dashti\n";
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "students-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const listTag = tag.trim();
    if (!listTag) {
      setResult("");
      alert("Please enter a list name before uploading.");
      e.target.value = "";
      return;
    }
    const reader = new FileReader();
    setResult("");
    setProblem("");
    reader.onerror = () => setProblem("The file could not be read.");
    reader.onload = async () => {
      const text = String(reader.result ?? "");
      // Excel's plain "CSV" breaks Arabic names; refuse it rather than save them broken.
      if (text.includes("\uFFFD")) {
        setProblem('The Arabic text in this file is not readable. In Excel, save it as "CSV UTF-8" and upload again.');
        return;
      }
      const rows = parseCSV(text).filter((r) => r.some((c) => c.trim() !== ""));
      // Drop the header row if it looks like one.
      const head0 = rows[0]?.[0]?.trim().toLowerCase();
      if (head0 === "name" || head0 === "phone") rows.shift();

      const valid: BulkRow[] = [];
      let skipped = 0;
      let repeated = 0;
      const phones = new Set<string>();
      for (const r of rows) {
        let name = (r[0] ?? "").trim();
        let phone = normPhone(r[1] ?? "");
        // If the phone column is empty but the first column holds the number
        // (a phone-only file), use that instead.
        if (!phone && normPhone(name)) {
          phone = normPhone(name);
          name = "";
        }
        const phone2 = normPhone(r[2] ?? "");
        const school = (r[3] ?? "").trim();
        const gender = normGender(r[4] ?? "");
        const studentNumber = (r[5] ?? "").trim();
        const acceptedCountry = (r[6] ?? "").trim();
        const major = (r[7] ?? "").trim();
        // "With MASAR" counts as MASAR if the cell contains "masar" or a yes.
        const wm = (r[8] ?? "").trim().toLowerCase();
        const withMasar =
          wm.includes("masar") ||
          ["yes", "y", "1", "true", "✓", "نعم"].includes(wm);
        const masarEmployee = withMasar ? (r[9] ?? "").trim() : "";
        // Only the phone is required; everything else is optional.
        if (!phone) {
          skipped++;
          continue;
        }
        // The same number twice in one file is one student.
        if (phones.has(phone)) {
          repeated++;
          continue;
        }
        phones.add(phone);
        // Imported unassigned, tagged with the list name.
        valid.push({
          name: name || phone,
          phone,
          school,
          assignedTo: "",
          tag: listTag,
          gender,
          studentNumber,
          phone2,
          acceptedCountry,
          major,
          withMasar,
          masarEmployee,
        });
      }
      const wrong = valid.filter((v) => v.phone.length !== 8).length;
      if (!valid.length) {
        setProblem("No students with a phone number were found in the file.");
        return;
      }
      setBusy(`Uploading 0 of ${valid.length}…`);
      try {
        await onImport(valid, (n) => setBusy(`Uploading ${n} of ${valid.length}…`));
      } catch (e) {
        setProblem(
          `The upload stopped: ${e instanceof Error ? e.message : "unknown error"}. ` +
            `Filter by the list "${listTag}" and delete what was added before uploading again.`
        );
        setBusy("");
        return;
      }
      setResult(
        `Imported ${valid.length} student(s) into list "${listTag}".` +
          (repeated ? ` ${repeated} repeated phone number(s) in the file were left out.` : "") +
          (skipped ? ` ${skipped} row(s) without a phone were skipped.` : "") +
          (wrong ? ` ${wrong} have a phone that is not 8 digits, so Masar cannot check them.` : "") +
          " They are unassigned."
      );
      // Then ask the main website who is already registered there.
      try {
        const r = await checkMasar((n, of) =>
          setBusy(`Checking with the main Masar website: ${n} of ${of}…`)
        );
        setResult(
          (prev) =>
            `${prev} Checked with Masar: ${r.matches.length} already registered, ${r.closed} closed. ` +
            `Use the "Main Masar website" filter to assign only students who are not in Masar.`
        );
      } catch (e) {
        setProblem(
          `The students are saved, but the Masar check did not finish: ${
            e instanceof Error ? e.message : "unknown error"
          } Run it again from the Masar Check page.`
        );
      }
      setBusy("");
      onChecked();
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  return (
    <div className="space-y-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
      <h3 className="font-semibold text-slate-800">Bulk upload students</h3>
      <p className="text-sm text-slate-500">
        Download the template, fill it in (columns:{" "}
        <span className="font-medium">
          Name, Phone, Phone 2, School, Gender, Student Number, Accepted
          Country, Major, With MASAR, MASAR Employee
        </span>
        ), then upload it. For <span className="font-medium">With MASAR</span>,
        write MASAR (or yes) if the student is with MASAR, and put the helping
        staff name in <span className="font-medium">MASAR Employee</span>.{" "}
        <span className="font-medium">Only Phone is required</span> — everything
        else is optional. Numbers with the Kuwait country code (965…) are
        accepted and trimmed automatically. Rows with no name show the phone
        number as the name. Uploaded students come in{" "}
        <span className="font-medium">unassigned</span> — select them in the list
        and use <span className="font-medium">Assign</span> to give them to an
        employee.
      </p>
      <label className="block max-w-xs">
        <span className="mb-1 block text-sm font-medium text-slate-600">
          List name <span className="text-red-500">*</span>
        </span>
        <input
          value={tag}
          onChange={(e) => setTag(e.target.value)}
          placeholder="e.g. Instagram June, School visit…"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={downloadTemplate}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100"
        >
          ⬇ Download template
        </button>
        <label className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700">
          Upload CSV
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={!!busy}
            onChange={handleFile}
            className="hidden"
          />
        </label>
        <button
          onClick={onCancel}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100"
        >
          Close
        </button>
      </div>
      {busy && (
        <p role="status" className="text-sm font-medium text-blue-700">
          {busy} Keep this page open.
        </p>
      )}
      {result && <p className="text-sm font-medium text-green-700">{result}</p>}
      {problem && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {problem}
        </p>
      )}
    </div>
  );
}

function AddStudentForm({
  employees,
  onAdd,
  onCancel,
}: {
  employees: { id: string; name: string }[];
  onAdd: (data: {
    name: string;
    phone: string;
    school?: string;
    assignedTo: string;
    gender: string;
    withMasar: boolean;
    masarEmployee: string;
  }) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [school, setSchool] = useState("");
  const [gender, setGender] = useState("N/A");
  const [assignedTo, setAssignedTo] = useState(employees[0]?.id ?? "");
  const [withMasar, setWithMasar] = useState(false);
  const [masarEmployee, setMasarEmployee] = useState("");
  const [error, setError] = useState("");

  function submit() {
    if (!name.trim()) return setError("Name is required.");
    if (!/^\d{8}$/.test(phone)) return setError("Phone must be exactly 8 digits.");
    if (!assignedTo) return setError("Please assign an employee.");
    onAdd({
      name: name.trim(),
      phone,
      school: school.trim(),
      assignedTo,
      gender,
      withMasar,
      masarEmployee: withMasar ? masarEmployee.trim() : "",
    });
  }

  return (
    <div className="space-y-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
      <h3 className="font-semibold text-slate-800">Add a student</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-600">
            Name <span className="text-red-500">*</span>
          </span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-600">
            Phone number (8 digits) <span className="text-red-500">*</span>
          </span>
          <input
            value={phone}
            inputMode="numeric"
            maxLength={8}
            onChange={(e) =>
              setPhone(e.target.value.replace(/\D/g, "").slice(0, 8))
            }
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-600">
            School name <span className="text-slate-400">(optional)</span>
          </span>
          <input
            value={school}
            onChange={(e) => setSchool(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-600">
            Gender
          </span>
          <select
            value={gender}
            onChange={(e) => setGender(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500"
          >
            <option value="M">M</option>
            <option value="F">F</option>
            <option value="N/A">N/A</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-600">
            Assign to
          </span>
          <select
            value={assignedTo}
            onChange={(e) => setAssignedTo(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500"
          >
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* With MASAR */}
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={withMasar}
          onChange={(e) => setWithMasar(e.target.checked)}
          className="h-5 w-5"
        />
        Student is with MASAR
      </label>
      {withMasar && (
        <label className="block max-w-xs">
          <span className="mb-1 block text-sm font-medium text-slate-600">
            MASAR employee (who is helping)
          </span>
          <input
            value={masarEmployee}
            onChange={(e) => setMasarEmployee(e.target.value)}
            placeholder="e.g. Ahmad Dashti"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
          />
        </label>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex justify-end gap-2">
        <button
          onClick={onCancel}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100"
        >
          Cancel
        </button>
        <button
          onClick={submit}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700"
        >
          Add student
        </button>
      </div>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { v: string; l: string }[];
}) {
  return (
    <label className="flex items-center gap-1.5 text-sm text-slate-600">
      {label}:
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-700"
      >
        {options.map((o) => (
          <option key={o.v} value={o.v}>
            {o.l}
          </option>
        ))}
      </select>
    </label>
  );
}
