import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-6 py-24">
      <h1 className="text-4xl font-semibold tracking-tight">CoFlow</h1>
      <p className="mt-4 text-lg text-neutral-600">
        A live run of show. Build the rundown, call the show, and every crew device follows along.
      </p>
      <div className="mt-8">
        <Link href="/app" className="rounded-md bg-neutral-900 px-4 py-2 text-white hover:bg-neutral-700">
          Open CoFlow
        </Link>
      </div>
    </main>
  );
}
