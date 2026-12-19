import { describe, expect, it } from "vitest";
import { byPosition } from "@/lib/ordering";
import {
  cellsOf,
  dropdownOptions,
  editorReducer,
  positionAfterIndex,
  positionForMove,
  type EditorItem,
  type EditorState,
} from "./rundown-state";

const item = (id: string, position: string, extra: Partial<EditorItem> = {}): EditorItem => ({
  id,
  position,
  kind: "item",
  title: id,
  duration_seconds: 60,
  notes: "",
  cells: {},
  ...extra,
});

const base: EditorState = {
  rundown: { id: "r", name: "Show", scheduled_start: null, target_end: null, status: "draft" },
  columns: [{ id: "c1", name: "Audio", type: "text", options: [], width: 160, position: "a0", hidden: false }],
  items: [item("a", "a0"), item("b", "a1"), item("c", "a2")],
};
const ids = (s: EditorState) => s.items.map((i) => i.id);

describe("editorReducer", () => {
  it("keeps items sorted when upserting and repositioning", () => {
    let s = editorReducer(base, { type: "item/upsert", item: item("z", "a0V") });
    expect(ids(s)).toEqual(["a", "z", "b", "c"]);
    s = editorReducer(s, { type: "item/patch", id: "a", patch: { position: "a3" } });
    expect(ids(s)).toEqual(["z", "b", "c", "a"]);
  });

  it("replaces an existing item on upsert (remote echo of a local insert)", () => {
    const s = editorReducer(base, { type: "item/upsert", item: item("b", "a1", { title: "Remote" }) });
    expect(s.items).toHaveLength(3);
    expect(s.items[1].title).toBe("Remote");
  });

  it("sets and clears one cell without touching the others", () => {
    let s = editorReducer(base, { type: "item/cell", id: "a", columnId: "c1", value: "Mic 1" });
    s = editorReducer(s, { type: "item/cell", id: "a", columnId: "c2", value: "Cam 2" });
    expect(cellsOf(s.items[0])).toEqual({ c1: "Mic 1", c2: "Cam 2" });
    s = editorReducer(s, { type: "item/cell", id: "a", columnId: "c1", value: "" });
    expect(cellsOf(s.items[0])).toEqual({ c2: "Cam 2" });
  });

  it("deletes items and columns", () => {
    let s = editorReducer(base, { type: "item/delete", id: "b" });
    s = editorReducer(s, { type: "column/delete", id: "c1" });
    expect(ids(s)).toEqual(["a", "c"]);
    expect(s.columns).toEqual([]);
  });

  it("sorts on reset", () => {
    const s = editorReducer(base, { type: "reset", state: { ...base, items: [item("y", "a5"), item("x", "a4")] } });
    expect(ids(s)).toEqual(["x", "y"]);
  });
});

describe("positions", () => {
  const list = base.items;
  const moved = (from: number, to: number) => {
    const pos = positionForMove(list, from, to)!;
    return list.map((i, k) => (k === from ? { ...i, position: pos } : i)).sort(byPosition).map((i) => i.id);
  };

  it("moves a row down, up, to the start and to the end", () => {
    expect(moved(0, 1)).toEqual(["b", "a", "c"]);
    expect(moved(2, 1)).toEqual(["a", "c", "b"]);
    expect(moved(2, 0)).toEqual(["c", "a", "b"]);
    expect(moved(0, 2)).toEqual(["b", "c", "a"]);
  });

  it("returns null when nothing moves", () => {
    expect(positionForMove(list, 1, 1)).toBeNull();
    expect(positionForMove(list, 0, 5)).toBeNull();
  });

  it("inserts after an index", () => {
    const p = positionAfterIndex(list, 0);
    expect(p > "a0" && p < "a1").toBe(true);
    expect(positionAfterIndex(list, 2) > "a2").toBe(true);
    expect(positionAfterIndex(list, -1) < "a0").toBe(true);
    expect(positionAfterIndex([], -1)).toBeTypeOf("string");
  });

  it("reads dropdown options defensively", () => {
    expect(dropdownOptions({ options: ["A", 2, "B"] })).toEqual(["A", "B"]);
    expect(dropdownOptions({ options: null })).toEqual([]);
  });
});
