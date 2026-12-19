"use client";

import { useEffect, useState } from "react";
import { friendlyAuthError, safeNext } from "@/lib/auth-messages";
import { createClient } from "@/lib/supabase/client";

export function Callback() {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const query = new URLSearchParams(window.location.search);
    const next = safeNext(query.get("next"));
    const go = (path: string) => window.location.replace(path);
    const fail = async (message: string) => {
      // A used link fails, but this browser may already be signed in from the first click.
      const { data } = await createClient().auth.getSession();
      if (data.session) return go(next);
      setFailed(true);
      go(`/login?${new URLSearchParams({ error: friendlyAuthError(message), next })}`);
    };

    const accessToken = hash.get("access_token");
    const refreshToken = hash.get("refresh_token");
    if (accessToken && refreshToken) {
      createClient()
        .auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
        .then(({ error }) => (error ? fail(error.message) : go(next)));
    } else if (query.get("code") || query.get("token_hash")) {
      // Hand server-verifiable links to the confirm route.
      go(`/auth/confirm${window.location.search}`);
    } else {
      fail(hash.get("error_description") ?? query.get("error_description") ?? "Missing sign-in code");
    }
  }, []);

  return <p className="text-neutral-600">{failed ? "That sign-in link didn't work." : "Signing you in…"}</p>;
}
