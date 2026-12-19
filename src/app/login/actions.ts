"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { friendlyAuthError, safeNext } from "@/lib/auth-messages";

function loginUrl(params: Record<string, string>) {
  return `/login?${new URLSearchParams(params).toString()}`;
}

export async function sendMagicLink(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const next = safeNext(formData.get("next"));
  if (!email) redirect(loginUrl({ error: "Enter your email.", next }));

  // Send the link back to the host the person is using, so the session cookie lands there.
  const origin = (await headers()).get("origin") ?? process.env.NEXT_PUBLIC_SITE_URL ?? "";
  // Implicit flow, not PKCE: a PKCE link only works in the browser that asked for it, so links
  // opened from a phone's mail app fail. The default email's link lands on /auth/callback with the
  // session in the URL hash; our custom template (supabase/templates) uses /auth/confirm instead.
  const supabase = createPlainClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) redirect(loginUrl({ error: friendlyAuthError(error.message), email, next }));
  redirect(loginUrl({ sent: email, next }));
}

/** Signs in with the code from the email, for when the link opens in another browser or app. */
export async function verifyCode(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const token = String(formData.get("code") ?? "").replace(/\D/g, "");
  const next = safeNext(formData.get("next"));
  if (!token) redirect(loginUrl({ sent: email, next, error: "Enter the code from the email." }));

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error) redirect(loginUrl({ sent: email, next, error: friendlyAuthError(error.message) }));
  redirect(next);
}
