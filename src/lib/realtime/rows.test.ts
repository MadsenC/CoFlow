import { describe, expect, it } from "vitest";
import { applyRowChange } from "./rows";

type Row = { id: string; title: string };
const rows: Row[] = [
  { id: "a", title: "A" },
  { id: "b", title: "B" },
];

describe("applyRowChange", () => {
  it("appends inserted rows", () => {
    expect(applyRowChange(rows, { eventType: "INSERT", new: { id: "c", title: "C" }, old: {} })).toHaveLength(3);
  });

  it("replaces updated rows in place", () => {
    const next = applyRowChange(rows, { eventType: "UPDATE", new: { id: "a", title: "A2" }, old: { id: "a" } });
    expect(next.map((r) => r.title)).toEqual(["A2", "B"]);
    expect(rows[0].title).toBe("A");
  });

  it("treats an update for an unknown row as an insert", () => {
    expect(applyRowChange(rows, { eventType: "UPDATE", new: { id: "z", title: "Z" }, old: {} })).toHaveLength(3);
  });

  it("removes deleted rows and keeps identity when nothing matches", () => {
    expect(applyRowChange(rows, { eventType: "DELETE", new: {}, old: { id: "b" } })).toEqual([rows[0]]);
    expect(applyRowChange(rows, { eventType: "DELETE", new: {}, old: { id: "x" } })).toBe(rows);
  });

  it("supports a custom key", () => {
    const live = [{ rundown_id: "r", current_item_id: null as string | null }];
    const next = applyRowChange(live, { eventType: "UPDATE", new: { rundown_id: "r", current_item_id: "i" }, old: {} }, "rundown_id");
    expect(next[0].current_item_id).toBe("i");
  });
});
