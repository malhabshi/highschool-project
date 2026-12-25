// Server only: the connection to the main Masar website. The secret key lives in
// MASAR_API_KEY (never NEXT_PUBLIC_), so the browser never sees it.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

// The main Masar website. MASAR_API_URL replaces it if the address ever changes.
const MAIN_SITE = "https://studio--studio-9484431255-91d96.us-central1.hosted.app";

export type Caller = {
  id: string;
  name: string;
  email: string;
  admin: boolean;
  db: SupabaseClient; // acts as the signed-in person
};

// Who is calling? null when not signed in.
export async function getCaller(req: Request): Promise<Caller | null> {
  const token = req.headers.get("Authorization")?.replace("Bearer ", "");
  if (!token) return null;
  const db = createClient(url, anonKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const {
    data: { user },
  } = await db.auth.getUser(token);
  if (!user) return null;
  const { data: profile } = await db
    .from("profiles")
    .select("name, email, role")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile) return null;
  return {
    id: user.id,
    name: profile.name || "",
    email: profile.email || user.email || "",
    admin: profile.role === "admin",
    db,
  };
}

export class MasarError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

// POST to the main website and return its JSON answer.
export async function callMasar<T>(path: string, body: unknown): Promise<T> {
  const base = (process.env.MASAR_API_URL || MAIN_SITE).replace(/\/+$/, "");
  const key = process.env.MASAR_API_KEY?.trim();
  if (!key)
    throw new MasarError("The Masar website is not connected yet.", 503);
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new MasarError("Could not reach the Masar website. Please try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data)
    throw new MasarError(
      res.status === 401
        ? "The Masar website refused the connection key."
        : data?.error || `The Masar website answered with an error (${res.status}).`
    );
  return data as T;
}

// Kuwait numbers as 8 digits; "" when it isn't one.
export function kuwaitPhone(raw: string | null | undefined): string {
  let d = (raw ?? "").replace(/\D/g, "").replace(/^00/, "");
  if (d.length === 11 && d.startsWith("965")) d = d.slice(3);
  if (d.length === 9 && d.startsWith("0")) d = d.slice(1);
  return d.length === 8 ? d : "";
}

// Students per lookup: up to 2 phones each, and the main website takes 300.
export const CHECK_SIZE = 150;

type Answer = {
  phone: string;
  found: boolean;
  closed?: boolean;
  student_id?: string;
  has_applications?: boolean;
};

const phonesOf = (r: { phone: string | null; phone2: string | null }) =>
  [kuwaitPhone(r.phone), kuwaitPhone(r.phone2)].filter(Boolean);

// Asks the main website about up to CHECK_SIZE students and saves the answers.
export async function checkStudents(
  db: SupabaseClient,
  rows: { id: string; phone: string | null; phone2: string | null }[]
) {
  const phones = [...new Set(rows.flatMap(phonesOf))];
  if (!phones.length) return [];
  const { results } = await callMasar<{ results: Answer[] }>(
    "/api/external/students/lookup",
    { phones }
  );
  // Every phone must be answered, or a student could wrongly look "not found".
  const answered = new Map((results ?? []).map((r) => [r.phone, r]));
  if (phones.some((p) => !answered.has(p)))
    throw new MasarError("The Masar website gave an incomplete answer.");

  const checked_at = new Date().toISOString();
  const checks = rows
    .filter((r) => phonesOf(r).length) // no valid number: stays "not checked"
    .map((r) => {
      const found = phonesOf(r)
        .map((p) => answered.get(p) as Answer)
        .filter((a) => a.found);
      // Open wins: one open profile is enough to not call.
      const open = found.filter((a) => a.closed === false);
      const used = open.length ? open : found;
      return {
        student_id: r.id,
        status: open.length ? "open" : found.length ? "closed" : "none",
        masar_student_id: used[0]?.student_id ?? null,
        has_applications: used.some((a) => a.has_applications === true)
          ? true
          : used.some((a) => a.has_applications === false)
            ? false
            : null,
        checked_at,
      };
    });
  const { error } = await db.from("masar_checks").upsert(checks);
  if (error) throw new MasarError("The result could not be saved.", 500);
  return checks;
}
