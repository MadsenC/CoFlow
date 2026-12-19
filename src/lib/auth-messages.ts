/** A same-site path to go to after sign-in, or /app. */
export function safeNext(raw: unknown): string {
  const next = typeof raw === "string" ? raw : "";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/login") ? next : "/app";
}

/** Turns Supabase Auth errors into something a person can act on. */
export function friendlyAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("rate limit") || m.includes("security purposes") || m.includes("too many")) {
    return "Too many sign-in emails were sent. Wait a minute, then try again, or use the code from the last email.";
  }
  if (m.includes("expired") || m.includes("invalid") || m.includes("not found") || m.includes("code verifier")) {
    return "That link or code has expired or was already used. Request a new one below.";
  }
  if (m.includes("missing sign-in code")) return "That sign-in link was incomplete. Request a new one below.";
  return message;
}

/**
 * The `next` path inside an email's `redirect_to` (the emailRedirectTo the app asked for). Emails
 * link to the Site URL, so this is how the page someone was headed to survives the round trip.
 */
export function nextFromRedirect(redirectTo: string | null): string | null {
  if (!redirectTo) return null;
  try {
    return new URL(redirectTo).searchParams.get("next");
  } catch {
    return null;
  }
}
