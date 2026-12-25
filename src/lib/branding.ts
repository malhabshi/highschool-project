"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { uid } from "@/lib/uid";

// The logo is shown in several places at once (sidebar, top bar); share one
// download between them instead of fetching the image for each.
let cachedLogo: string | null | undefined; // undefined = not loaded yet
let inflight: Promise<string | null> | null = null;

function fetchLogo(): Promise<string | null> {
  inflight ??= Promise.resolve(
    supabase.from("settings").select("logo").eq("id", 1).maybeSingle()
  )
    .then(({ data }) => (cachedLogo = (data?.logo as string) ?? null))
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

// Cloud-backed: one global logo (in the settings row id=1) shared by everyone.
export function useLogo() {
  const [logo, setLogoState] = useState<string | null>(cachedLogo ?? null);

  const refetch = useCallback(async () => {
    setLogoState(await fetchLogo());
  }, []);

  useEffect(() => {
    refetch();
    const channel = supabase
      .channel(`settings-${uid()}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "settings" },
        () => refetch()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [refetch]);

  const setLogo = useCallback(async (value: string) => {
    cachedLogo = value;
    setLogoState(value); // optimistic
    await supabase.from("settings").update({ logo: value }).eq("id", 1);
  }, []);

  const clearLogo = useCallback(async () => {
    cachedLogo = null;
    setLogoState(null);
    await supabase.from("settings").update({ logo: null }).eq("id", 1);
  }, []);

  return { logo, setLogo, clearLogo };
}
