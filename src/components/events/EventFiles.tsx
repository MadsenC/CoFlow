"use client";

import { useRef, useState, useTransition, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { EVENT_FILES_BUCKET, type EventFile, type EventFolder } from "@/lib/database.types";
import { MAX_FILE_BYTES, eventObjectPath, fileKind, formatBytes, type FileKind } from "@/lib/event-files";
import { createFolder, deleteFile, deleteFolder, moveFile, recordFiles, renameFolder, type UploadedFile } from "@/app/p/[projectId]/actions";
import { pillStyles } from "@/components/ui";

export type FileWithUrl = EventFile & { url: string | null };

const KIND_STYLE: Record<FileKind, [string, string]> = {
  image: ["IMG", "bg-purple-500/15 text-purple-600 dark:text-purple-300"],
  video: ["VID", "bg-pink-500/15 text-pink-600 dark:text-pink-300"],
  audio: ["AUD", "bg-orange-500/15 text-orange-600 dark:text-orange-300"],
  pdf: ["PDF", "bg-red-500/15 text-red-600 dark:text-red-300"],
  doc: ["DOC", "bg-blue-500/15 text-blue-600 dark:text-blue-300"],
  sheet: ["XLS", "bg-green-500/15 text-green-700 dark:text-green-300"],
  slides: ["PPT", "bg-amber-500/15 text-amber-700 dark:text-amber-300"],
  other: ["FILE", "bg-surface-3 text-muted"],
};

const ALL = "all";

/** Files uploaded to an event, with folders. Uploads go straight to storage, then get recorded. */
export function EventFiles({
  workspaceId,
  projectId,
  folders,
  files,
  editable,
  timeZone,
}: {
  workspaceId: string;
  projectId: string;
  folders: EventFolder[];
  files: FileWithUrl[];
  editable: boolean;
  timeZone: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [current, setCurrent] = useState<string>(ALL);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [naming, setNaming] = useState<null | "new" | "rename">(null);
  const [pending, startTransition] = useTransition();

  const folder = folders.find((f) => f.id === current) ?? null;
  const shown = current === ALL ? files : files.filter((f) => f.folder_id === current);
  const countIn = (id: string) => files.filter((f) => f.folder_id === id).length;
  const dateFmt = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" });

  const upload = (list: File[]) => {
    if (!editable || list.length === 0) return;
    setError(null);
    const tooBig = list.filter((f) => f.size > MAX_FILE_BYTES);
    const ok = list.filter((f) => f.size <= MAX_FILE_BYTES);
    if (tooBig.length) setError(`${tooBig.map((f) => f.name).join(", ")} ${tooBig.length === 1 ? "is" : "are"} over the 50 MB limit.`);
    if (ok.length === 0) return;
    startTransition(async () => {
      const storage = createClient().storage.from(EVENT_FILES_BUCKET);
      const done: UploadedFile[] = [];
      for (const [i, file] of ok.entries()) {
        setProgress(`Uploading ${i + 1} of ${ok.length}…`);
        const path = eventObjectPath(workspaceId, projectId, file.name, crypto.randomUUID());
        const { error: upErr } = await storage.upload(path, file, { contentType: file.type || undefined });
        if (upErr) {
          setError(`${file.name}: ${upErr.message}`);
          continue;
        }
        done.push({ name: file.name, storage_path: path, size_bytes: file.size, mime_type: file.type });
      }
      const res = await recordFiles(projectId, folder?.id ?? null, done);
      if (res.error) setError(res.error);
      setProgress(null);
      router.refresh();
    });
  };

  const run = (fn: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      const res = await fn();
      setError(res.error ?? null);
    });

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    upload(Array.from(e.dataTransfer.files));
  };

  return (
    <div
      onDragOver={(e) => {
        if (!editable || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={onDrop}
      className={`relative transition-colors ${dragging ? "bg-accent/5" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
        <nav aria-label="Folders" className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <FolderPill active={current === ALL} onClick={() => setCurrent(ALL)} label="All files" count={files.length} />
          {folders.map((f) => (
            <FolderPill key={f.id} active={current === f.id} onClick={() => setCurrent(f.id)} label={f.name} count={countIn(f.id)} folder />
          ))}
          {editable && naming === "new" ? (
            <NameInput
              placeholder="Folder name"
              onDone={(name) => {
                setNaming(null);
                if (name) run(async () => {
                  const res = await createFolder(projectId, name);
                  if (res.id) setCurrent(res.id);
                  return res;
                });
              }}
            />
          ) : (
            editable && (
              <button type="button" onClick={() => setNaming("new")} className="rounded-full border border-dashed border-line-strong px-3 py-1 text-sm text-muted transition-colors hover:border-fg hover:text-fg">
                + Folder
              </button>
            )
          )}
        </nav>
        {editable && (
          <div className="flex items-center gap-2">
            {folder && naming === "rename" && (
              <NameInput
                initial={folder.name}
                placeholder="Folder name"
                onDone={(name) => {
                  setNaming(null);
                  if (name && name !== folder.name) run(() => renameFolder(projectId, folder.id, name));
                }}
              />
            )}
            {folder && naming !== "rename" && (
              <>
                <button type="button" className={pillStyles.ghost} onClick={() => setNaming("rename")}>
                  Rename
                </button>
                <button
                  type="button"
                  className={`${pillStyles.ghost} hover:text-live`}
                  onClick={() => {
                    setCurrent(ALL);
                    run(() => deleteFolder(projectId, folder.id));
                  }}
                  title="Delete the folder. Its files move to All files."
                >
                  Delete folder
                </button>
              </>
            )}
            <button type="button" className={pillStyles.secondary} disabled={pending} onClick={() => input.current?.click()}>
              {progress ?? (folder ? `Upload to ${folder.name}` : "Upload files")}
            </button>
            <input
              ref={input}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const list = Array.from(e.target.files ?? []);
                e.target.value = "";
                upload(list);
              }}
            />
          </div>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="px-7 py-8 text-center text-sm text-muted">
          {current === ALL ? "No files yet." : "This folder is empty."}
          {editable && " Drop files here or use Upload. Run-of-show PDFs, scripts, graphics and stage plots all work (up to 50 MB each)."}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((f) => {
            const [tag, tone] = KIND_STYLE[fileKind(f.mime_type, f.name)];
            return (
              <li key={f.id} className="group flex animate-row-in items-center gap-3 px-5 py-2.5 transition-colors hover:bg-surface">
                <span className={`flex h-8 w-10 shrink-0 items-center justify-center rounded-lg font-mono text-[10px] font-semibold ${tone}`}>{tag}</span>
                <span className="min-w-0 flex-1">
                  {f.url ? (
                    <a href={f.url} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium hover:text-accent">
                      {f.name}
                    </a>
                  ) : (
                    <span className="block truncate text-sm font-medium">{f.name}</span>
                  )}
                  <span className="block text-xs text-muted">
                    {formatBytes(f.size_bytes)} · {dateFmt.format(new Date(f.created_at))}
                    {current === ALL && f.folder_id && ` · ${folders.find((x) => x.id === f.folder_id)?.name ?? ""}`}
                  </span>
                </span>
                {editable && (
                  <div className="flex items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                    {folders.length > 0 && (
                      <select
                        aria-label={`Move ${f.name} to folder`}
                        value={f.folder_id ?? ""}
                        onChange={(e) => run(() => moveFile(projectId, f.id, e.target.value || null))}
                        className="rounded-full border border-line bg-bg px-2 py-1 text-xs text-muted focus:outline-none focus:ring-2 focus:ring-accent/25"
                      >
                        <option value="">No folder</option>
                        {folders.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      aria-label={`Delete ${f.name}`}
                      onClick={() => run(() => deleteFile(projectId, f.id))}
                      className="flex size-7 items-center justify-center rounded-full text-faint transition hover:bg-live/10 hover:text-live"
                    >
                      ×
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && <p role="alert" className="mx-5 my-3 rounded-lg bg-live/10 px-3 py-2 text-sm text-live">{error}</p>}
      {dragging && (
        <div className="pointer-events-none absolute inset-2 flex animate-fade-in items-center justify-center rounded-xl border-2 border-dashed border-accent bg-bg/80 text-sm font-medium text-accent">
          Drop to upload{folder ? ` to ${folder.name}` : ""}
        </div>
      )}
    </div>
  );
}

function FolderPill({ active, onClick, label, count, folder }: { active: boolean; onClick: () => void; label: string; count: number; folder?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex max-w-56 items-center gap-1.5 rounded-full px-3 py-1 text-sm transition-colors ${active ? "bg-fg text-bg" : "text-muted hover:bg-surface-2 hover:text-fg"}`}
    >
      {folder && (
        <svg viewBox="0 0 16 16" className="size-3.5 shrink-0" aria-hidden>
          <path d="M2 4.5A1.5 1.5 0 013.5 3h3l1.5 1.5h4.5A1.5 1.5 0 0114 6v5.5a1.5 1.5 0 01-1.5 1.5h-9A1.5 1.5 0 012 11.5z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      )}
      <span className="truncate">{label}</span>
      <span className={`font-mono text-xs tabular-nums ${active ? "text-bg/70" : "text-faint"}`}>{count}</span>
    </button>
  );
}

function NameInput({ initial = "", placeholder, onDone }: { initial?: string; placeholder: string; onDone: (name: string) => void }) {
  return (
    <input
      autoFocus
      defaultValue={initial}
      placeholder={placeholder}
      aria-label={placeholder}
      maxLength={120}
      onBlur={(e) => onDone(e.currentTarget.value.trim())}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.currentTarget.value = "";
          e.currentTarget.blur();
        }
      }}
      className="w-40 rounded-full border border-line bg-bg px-3 py-1 text-sm focus:border-accent focus:ring-2 focus:ring-accent/25 focus:outline-none"
    />
  );
}
