import { NextResponse } from "next/server";
import { CHECK_SIZE as PAGE, checkStudents, getCaller, MasarError } from "@/lib/masar-server";

export const maxDuration = 60;

const COLUMNS = "id, name, phone, phone2, school, assigned_to, sent_to_masar_at";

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

  try {
    const checks = await checkStudents(caller.db, rows);
    const byId = new Map(rows.map((r) => [r.id, r]));
    return NextResponse.json({
      status: single ? checks[0]?.status ?? null : undefined,
      hasApplications: single ? checks[0]?.has_applications ?? null : undefined,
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
