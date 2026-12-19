import { Suspense } from "react";
import { Callback } from "./callback";

/** Landing page for the default Supabase sign-in email: the session arrives in the URL hash. */
export default function AuthCallbackPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 py-24">
      <Suspense>
        <Callback />
      </Suspense>
    </main>
  );
}
