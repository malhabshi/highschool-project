import { NextResponse } from "next/server";
import { callMasar, getCaller, MasarError } from "@/lib/masar-server";

export const maxDuration = 60;

type Sent = { student_id: string; created: boolean };

// Send one student's full profile to the main Masar website. The student is
// marked as sent only after the main website confirms it.
export async function POST(req: Request) {
  const caller = await getCaller(req);
  if (!caller)
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });

  // The main website writes this name in the student's note.
  if (!caller.name.trim())
    return NextResponse.json(
      { error: "Your account has no name. Ask an admin to add it on the Users page." },
      { status: 400 }
    );

  const { studentId } = await req.json().catch(() => ({}));
  if (typeof studentId !== "string" || !studentId)
    return NextResponse.json({ error: "Missing student." }, { status: 400 });

  const [{ data: s }, { data: questions, error: qError }] = await Promise.all([
    caller.db.from("students").select("*").eq("id", studentId).maybeSingle(),
    caller.db.from("questions").select("id, label").order("position"),
  ]);
  if (!s)
    return NextResponse.json({ error: "Student not found." }, { status: 404 });
  if (qError)
    return NextResponse.json({ error: "Could not read the answers. Please try again." }, { status: 500 });
  if (!caller.admin && s.assigned_to !== caller.id)
    return NextResponse.json(
      { error: "You can only send your own students." },
      { status: 403 }
    );
  if (s.sent_to_masar_at)
    return NextResponse.json({ sentAt: s.sent_to_masar_at, created: false });

  const text = (v: unknown) =>
    v === true ? "Yes" : v === false ? "No" : Array.isArray(v) ? v.join(", ") : "";
  const answers = [
    ...(questions ?? []).map((q) => ({
      question: String(q.label).trim(),
      answer: text(s.answers?.[q.id]),
    })),
    {
      question: "كم نسبة الطالب بالكورس الأول؟",
      answer: s.first_course_grade == null ? "" : `${Number(s.first_course_grade)}%`,
    },
    { question: "رد على الاتصال حق اللقاء التنويري؟", answer: text(s.called_back) },
    { question: "راح يحضر اللقاء التنويري؟", answer: text(s.attending_meeting) },
  ].filter((a) => a.answer);

  const sentAt = new Date().toISOString();
  try {
    const result = await callMasar<Sent>("/api/external/students", {
      external_id: s.id,
      name: s.name,
      phone: s.phone,
      phone2: s.phone2 ?? "",
      school: s.school ?? "",
      gender: s.gender ?? "",
      major: s.major ?? "",
      accepted_country: s.accepted_country ?? "",
      student_number: s.student_number ?? "",
      list_name: s.tag ?? "",
      with_masar: !!s.with_masar,
      masar_employee: s.masar_employee ?? "",
      notes: s.notes ?? "",
      answers,
      sent_by: { name: caller.name.trim(), email: caller.email },
      sent_at: sentAt,
    });
    const { error } = await caller.db
      .from("students")
      .update({
        sent_to_masar_at: sentAt,
        sent_to_masar_by: caller.name.trim(),
        masar_student_id: result.student_id,
        // An admin sending it has reviewed it.
        ...(caller.admin ? { blue_seen: true } : {}),
      })
      .eq("id", s.id);
    // Sending again is safe: the main website recognises the same student.
    if (error)
      throw new MasarError("Masar received the student, but it could not be marked as sent. Press the button again.", 500);
    return NextResponse.json({ sentAt, created: result.created });
  } catch (e) {
    const status = e instanceof MasarError ? e.status : 500;
    const message = e instanceof MasarError ? e.message : "Something went wrong.";
    return NextResponse.json({ error: message }, { status });
  }
}
