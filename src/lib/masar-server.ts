// Server only: the connection to the main Masar website. The secret key lives in
// MASAR_API_KEY (never NEXT_PUBLIC_), so the browser never sees it.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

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
  const base = process.env.MASAR_API_URL?.replace(/\/+$/, "");
  const key = process.env.MASAR_API_KEY;
  if (!base || !key)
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
