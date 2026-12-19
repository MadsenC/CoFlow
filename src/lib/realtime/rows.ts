// Applying Supabase postgres_changes events to local row lists. Pure functions.

export type RowChange<T> = {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: T | Record<string, never>;
  old: Partial<T>;
};

/** Rows after one change event, keyed by `key` (default "id"). Returns the same array if nothing changed. */
export function applyRowChange<T extends Record<string, unknown>>(rows: T[], change: RowChange<T>, key: keyof T = "id"): T[] {
  if (change.eventType === "DELETE") {
    const id = change.old[key];
    if (id === undefined) return rows;
    const next = rows.filter((r) => r[key] !== id);
    return next.length === rows.length ? rows : next;
  }
  const row = change.new as T;
  const id = row[key];
  if (id === undefined) return rows;
  const index = rows.findIndex((r) => r[key] === id);
  if (index === -1) return [...rows, row];
  const next = rows.slice();
  next[index] = row;
  return next;
}
