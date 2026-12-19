/** Helpers for event files and logos kept in the private event-files storage bucket. */

const MAX_KEY_NAME = 120;

/** A storage-safe version of a file name: keeps letters, digits, dot, dash and underscore. */
export function safeObjectName(name: string): string {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|-+$/g, "");
  if (!cleaned) return "file";
  if (cleaned.length <= MAX_KEY_NAME) return cleaned;
  const dot = cleaned.lastIndexOf(".");
  const ext = dot > 0 && cleaned.length - dot <= 10 ? cleaned.slice(dot) : "";
  return cleaned.slice(0, MAX_KEY_NAME - ext.length) + ext;
}

/** Object path for a new file in an event: `<workspace>/<project>/<unique>-<name>`. */
export function eventObjectPath(workspaceId: string, projectId: string, fileName: string, unique: string): string {
  return `${workspaceId}/${projectId}/${unique}-${safeObjectName(fileName)}`;
}

/** True when a storage path sits inside the given event's folder. */
export function isEventPath(path: string, workspaceId: string, projectId: string): boolean {
  return path.startsWith(`${workspaceId}/${projectId}/`) && !path.includes("..");
}

/** "1.4 MB", "820 KB", "12 B". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

export type FileKind = "image" | "video" | "audio" | "pdf" | "doc" | "sheet" | "slides" | "other";

/** Rough file category from MIME type and extension, for icons. */
export function fileKind(mime: string, name: string): FileKind {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (["xls", "xlsx", "csv", "numbers"].includes(ext)) return "sheet";
  if (["ppt", "pptx", "key"].includes(ext)) return "slides";
  if (["doc", "docx", "txt", "rtf", "pages", "md"].includes(ext)) return "doc";
  return "other";
}

/** Largest file the bucket accepts (matches the migration). */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Largest logo we accept. */
export const MAX_LOGO_BYTES = 5 * 1024 * 1024;
