import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { CHECK_SIZE, checkStudents } from "@/lib/masar-server";

export const maxDuration = 300;

const STOP_AFTER_MS = 230_000; // leave time for the last request to finish
const FRESH_MS = 20 * 60 * 60 * 1000; // checked in the last 20 hours: skip

// The daily check (vercel.json). Vercel sends CRON_SECRET; an unset secret
// always refuses.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!key)
    return NextResponse.json({ error: "No database key." }, { status: 503 });

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", key, {
    auth: { persistSession: false },
  });
  const started = Date.now();
  const before = new Date(started - FRESH_MS).toISOString();
  let checked = 0;
  try {
    while (Date.now() - started < STOP_AFTER_MS) {
      const { data, error } = await db.rpc("students_due_masar_check", {
        p_before: before,
        p_limit: CHECK_SIZE,
      });
      if (error) throw new Error(error.message);
      const saved = data.length ? await checkStudents(db, data) : [];
      if (!saved.length) return NextResponse.json({ checked, finished: true });
      checked += saved.length;
    }
    return NextResponse.json({ checked, finished: false });
  } catch (e) {
    const error = e instanceof Error ? e.message : "Something went wrong.";
    console.error("[masar daily check]", error);
    return NextResponse.json({ checked, error }, { status: 502 });
  }
}
