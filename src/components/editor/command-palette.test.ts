import { describe, expect, it } from "vitest";
import { matchCommands, type Command } from "./command-palette";

const cmd = (id: string, label: string, keywords?: string): Command => ({ id, label, group: "g", keywords, run: () => {} });

describe("matchCommands", () => {
  it("needs every word and ranks label prefixes first", () => {
    const list = [cmd("a", "Open Prompter"), cmd("b", "Prompter notes"), cmd("c", "Export CSV", "excel sheets")];
    expect(matchCommands(list, "prompter").map((c) => c.id)).toEqual(["b", "a"]);
    expect(matchCommands(list, "export excel").map((c) => c.id)).toEqual(["c"]);
    expect(matchCommands(list, "open csv")).toEqual([]);
    expect(matchCommands(list, "")).toHaveLength(3);
  });
});
