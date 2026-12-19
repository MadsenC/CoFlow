import { requestOrigin } from "@/lib/origin";
import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { friendlyAuthError, nextFromRedirect, safeNext } from "@/lib/auth-messages";

/** Magic-link landing: exchanges the code or token for a session cookie. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const next = safeNext(url.searchParams.get("next") ?? nextFromRedirect(url.searchParams.get("redirect_to")));
  const supabase = await createClient();

  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;

  const { error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : tokenHash && type
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : { error: new Error("Missing sign-in code") };

  if (error) {
    // A second click on a used link fails, but the first click may already have signed this browser in.
    const { data } = await supabase.auth.getClaims();
    const target = data?.claims
      ? next
      : `/login?${new URLSearchParams({ error: friendlyAuthError(error.message), next })}`;
    return NextResponse.redirect(new URL(target, requestOrigin(request)));
  }
  return NextResponse.redirect(new URL(next, requestOrigin(request)));
}
