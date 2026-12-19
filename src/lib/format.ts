/** Formats a Postgres `date` ("2027-01-21") as "Jan 21, 2027" without shifting it across time zones. */
export function formatEventDate(date: string | null | undefined): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
}
