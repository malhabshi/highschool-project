import { NextResponse } from "next/server";
import { callMasar, getCaller, kuwaitPhone, MasarError } from "@/lib/masar-server";

export const maxDuration = 60;
export const preferredRegion = "fra1"; // next to the database

const PAGE = 150; // students per request (up to 2 phones each)
const COLUMNS = "id, name, phone, phone2, school, assigned_to, sent_to_masar_at";

type Lookup = {
  results: { phone: string; found: boolean; closed?: boolean; student_id?: string; applications?: number }[];
};
type Answer = Lookup["results"][number];

// Asks the main website about students and records the answer in masar_checks:
//   { page: 0 }        one page of all visible students (admins)
//   { studentId: id }  one student (admins, or the assigned employee)
export async function POST(req: Request) {
  const caller = await getCaller(req);
  if (!caller)
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });

  const { page, studentId } = await req.json().catch(() => ({}));
  const single = typeof studentId === "string" && studentId !== "";
  if (!single && !caller.admin)
    return NextResponse.json({ error: "Admins only." }, { status: 403 });
  if (!single && !(Number.isInteger(page) && page >= 0))
    return NextResponse.json({ error: "Missing page." }, { status: 400 });

  const table = caller.db.from("students");
  const { data: rows, error, count } = single
    ? await table.select(COLUMNS, { count: "exact" }).eq("id", studentId)
    : await table
        .select(COLUMNS, { count: "exact" })
        .is("masar_hidden_at", null)
        .order("id")
        .range(page * PAGE, page * PAGE + PAGE - 1);
  if (error)
    return NextResponse.json({ error: error.message }, { status: 500 });
  if (single && !caller.admin && rows[0]?.assigned_to !== caller.id)
    return NextResponse.json({ error: "Not your student." }, { status: 403 });

  const phonesOf = (r: { phone: string; phone2: string | null }) =>
    [kuwaitPhone(r.phone), kuwaitPhone(r.phone2)].filter(Boolean);
  const phones = [...new Set(rows.flatMap(phonesOf))];

  try {
    const { results } = phones.length
      ? await callMasar<Lookup>("/api/external/students/lookup", { phones })
      : { results: [] };
    // Every phone must be answered, or a student could wrongly look "not found".
    const answered = new Map(results.map((r) => [r.phone, r]));
    if (phones.some((p) => !answered.has(p)))
      throw new MasarError("The Masar website gave an incomplete answer.");

    const checkedAt = new Date().toISOString();
    const checks = rows
      .filter((r) => phonesOf(r).length) // no valid number: stays "not checked"
      .map((r) => {
        const found = phonesOf(r)
          .map((p) => answered.get(p) as Answer)
          .filter((a) => a.found);
        // Open wins: one open profile is enough to not call.
        const hit = found.find((a) => a.closed === false) ?? found[0];
        return {
          student_id: r.id as string,
          status: !hit ? "none" : hit.closed === false ? "open" : "closed",
          masar_student_id: hit?.student_id ?? null,
          applications: Number.isInteger(hit?.applications) ? hit!.applications! : null,
          checked_at: checkedAt,
        };
      });
    if (checks.length) {
      const { error: saveError } = await caller.db.from("masar_checks").upsert(checks);
      if (saveError) throw new MasarError("The result could not be saved.", 500);
    }

    const byId = new Map(rows.map((r) => [r.id, r]));
    return NextResponse.json({
      status: single ? checks[0]?.status ?? null : undefined,
      applications: single ? checks[0]?.applications ?? null : undefined,
      checkedAt,
      total: count ?? 0,
      pageSize: PAGE,
      checked: rows.length,
      closed: checks.filter((c) => c.status === "closed").length,
      matches: checks
        .filter((c) => c.status === "open")
        .map((c) => {
          const r = byId.get(c.student_id)!;
          return {
            id: r.id,
            name: r.name,
            phone: r.phone,
            school: r.school ?? "",
            assignedTo: r.assigned_to ?? "",
            sentAt: r.sent_to_masar_at,
          };
        }),
    });
  } catch (e) {
    const status = e instanceof MasarError ? e.status : 500;
    const message = e instanceof MasarError ? e.message : "Something went wrong.";
    return NextResponse.json({ error: message }, { status });
  }
}
