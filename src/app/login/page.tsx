import { Button, Input } from "@/components/ui";
import { sendMagicLink } from "./actions";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { sent, error, next } = await searchParams;
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 py-24">
      <h1 className="text-2xl font-semibold">Sign in to CoFlow</h1>
      {sent ? (
        <p className="mt-4 text-neutral-600">Check {String(sent)} for a sign-in link.</p>
      ) : (
        <form action={sendMagicLink} className="mt-6 flex flex-col gap-3">
          <input type="hidden" name="next" value={typeof next === "string" && next.startsWith("/") ? next : "/app"} />
          <Input name="email" type="email" placeholder="you@example.com" required autoFocus />
          <Button type="submit">Email me a sign-in link</Button>
          {error && <p className="text-sm text-red-600">{String(error)}</p>}
        </form>
      )}
    </main>
  );
}
