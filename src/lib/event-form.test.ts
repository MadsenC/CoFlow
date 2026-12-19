import { describe, expect, it } from "vitest";
import { parseEventForm } from "./event-form";

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

describe("parseEventForm", () => {
  it("trims values and turns blanks into null", () => {
    expect(parseEventForm(form({ name: "  Gala ", venue: " ", event_date: "", notes: "", time_zone: "America/Chicago" }))).toEqual({
      fields: { name: "Gala", venue: null, event_date: null, notes: null, time_zone: "America/Chicago" },
    });
  });

  it("keeps a valid date, venue and notes", () => {
    const r = parseEventForm(form({ name: "Gala", venue: "Hall A", event_date: "2027-01-21", notes: "Load-in 8am", time_zone: "UTC" }));
    expect(r).toEqual({ fields: { name: "Gala", venue: "Hall A", event_date: "2027-01-21", notes: "Load-in 8am", time_zone: "UTC" } });
  });

  it("rejects a missing or overlong name", () => {
    expect(parseEventForm(form({ name: "  " }))).toHaveProperty("error");
    expect(parseEventForm(form({ name: "x".repeat(201) }))).toHaveProperty("error");
  });

  it("rejects a bad date or time zone", () => {
    expect(parseEventForm(form({ name: "Gala", event_date: "21/01/2027" }))).toHaveProperty("error");
    expect(parseEventForm(form({ name: "Gala", time_zone: "Mars/Olympus" }))).toHaveProperty("error");
  });

  it("defaults the time zone to UTC", () => {
    expect(parseEventForm(form({ name: "Gala" }))).toMatchObject({ fields: { time_zone: "UTC" } });
  });
});
