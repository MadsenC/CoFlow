"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { EVENT_FILES_BUCKET } from "@/lib/database.types";
import { MAX_LOGO_BYTES, eventObjectPath } from "@/lib/event-files";
import { setEventLogo } from "@/app/p/[projectId]/actions";
import { Initials } from "@/components/ui";

/** The event's logo tile. Editors click it to upload or replace the logo, and can remove it. */
export function EventLogo({
  name,
  url,
  workspaceId,
  projectId,
  editable,
  size = "lg",
}: {
  name: string;
  url: string | null;
  workspaceId: string;
  projectId: string;
  editable: boolean;
  size?: "sm" | "lg";
}) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const box = size === "lg" ? "size-16 rounded-2xl" : "size-9 rounded-lg";

  const tile = url ? (
    // eslint-disable-next-line @next/next/no-img-element -- signed storage URL, not a static asset
    <img src={url} alt={`${name} logo`} className={`${box} border border-line bg-bg object-contain p-1`} />
  ) : (
    <Initials name={name} className={`${box} ${size === "lg" ? "text-lg" : ""}`} />
  );
  if (!editable) return tile;

  const upload = (file: File) => {
    setError(null);
    if (!file.type.startsWith("image/")) return setError("Choose an image file.");
    if (file.size > MAX_LOGO_BYTES) return setError("Logos can be up to 5 MB.");
    startTransition(async () => {
      const path = eventObjectPath(workspaceId, projectId, `logo-${file.name}`, crypto.randomUUID());
      const { error: upErr } = await createClient().storage.from(EVENT_FILES_BUCKET).upload(path, file, { contentType: file.type });
      if (upErr) return setError(upErr.message);
      const res = await setEventLogo(projectId, path);
      if (res.error) return setError(res.error);
      router.refresh();
    });
  };
  const remove = () =>
    startTransition(async () => {
      const res = await setEventLogo(projectId, null);
      if (res.error) setError(res.error);
      else router.refresh();
    });

  return (
    <div className="group/logo relative shrink-0">
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        title={url ? "Replace logo" : "Add a logo"}
        aria-label={url ? "Replace event logo" : "Add event logo"}
        className={`relative block ${box} overflow-hidden transition focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none`}
      >
        {tile}
        <span className={`absolute inset-0 flex items-center justify-center bg-black/50 text-[11px] font-medium text-white transition-opacity ${busy ? "opacity-100" : "opacity-0 group-hover/logo:opacity-100"}`}>
          {busy ? "Saving…" : url ? "Replace" : "Add logo"}
        </span>
      </button>
      {url && !busy && (
        <button
          type="button"
          onClick={remove}
          aria-label="Remove event logo"
          className="absolute -top-1.5 -right-1.5 hidden size-5 items-center justify-center rounded-full border border-line bg-bg text-xs text-muted shadow-sm group-hover/logo:flex hover:text-live"
        >
          ×
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) upload(file);
        }}
      />
      {error && <p role="alert" className="absolute top-full left-0 z-10 mt-1 w-56 animate-pop-in rounded-lg bg-live/10 px-2 py-1 text-xs text-live">{error}</p>}
    </div>
  );
}
