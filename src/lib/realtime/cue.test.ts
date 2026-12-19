import { describe, expect, it } from "vitest";
import { cuePointers, isTypingTarget } from "./cue";

const items = [
  { id: "h", kind: "header" as const, position: "a0" },
  { id: "two", kind: "item" as const, position: "a2" },
  { id: "one", kind: "item" as const, position: "a1" },
  { id: "h2", kind: "header" as const, position: "a3" },
  { id: "three", kind: "item" as const, position: "a4" },
];

describe("cuePointers", () => {
  it("points Next at the first item before the show starts", () => {
    expect(cuePointers(items, null, false)).toEqual({ currentId: null, nextId: "one", previousId: null });
  });

  it("has nothing to cue after the show ends", () => {
    expect(cuePointers(items, null, true).nextId).toBeNull();
  });

  it("skips headers and sorts by position", () => {
    expect(cuePointers(items, "two", true)).toEqual({ currentId: "two", nextId: "three", previousId: "one" });
  });

  it("has no next item on the last one", () => {
    expect(cuePointers(items, "three", true).nextId).toBeNull();
  });

  it("treats a deleted current item as not on air", () => {
    expect(cuePointers(items, "gone", true).currentId).toBeNull();
  });
});

describe("isTypingTarget", () => {
  it("detects text fields", () => {
    expect(isTypingTarget({ tagName: "INPUT", isContentEditable: false } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: "BUTTON", isContentEditable: false } as unknown as EventTarget)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
