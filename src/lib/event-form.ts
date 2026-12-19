/** Fields of an event (a `projects` row) that people can edit. */
export type EventFields = { name: string; event_date: string | null; venue: string | null; notes: string | null; time_zone: string };

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Reads and validates the edit-event form. Returns the fields to save, or a message to show. */
export function parseEventForm(form: FormData): { fields: EventFields } | { error: string } {
  const text = (key: string) => String(form.get(key) ?? "").trim();
  const name = text("name");
  if (!name) return { error: "Give the event a name." };
  if (name.length > 200) return { error: "Keep the name under 200 characters." };
  const date = text("event_date");
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "That date doesn't look right." };
  const timeZone = text("time_zone") || "UTC";
  if (!isTimeZone(timeZone)) return { error: "Pick a time zone from the list." };
  return {
    fields: { name, event_date: date || null, venue: text("venue") || null, notes: text("notes") || null, time_zone: timeZone },
  };
}
