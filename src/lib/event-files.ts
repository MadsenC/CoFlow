/** Helpers for event logos kept in the private event-files storage bucket. */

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

/** Largest logo we accept (matches the bucket limit). */
export const MAX_LOGO_BYTES = 1024 * 1024;
