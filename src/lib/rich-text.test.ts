import { describe, expect, it } from "vitest";
import { applyFormat, clearFormat, parseRich, plainText } from "./rich-text";

describe("parseRich", () => {
  it("parses bold, italic, underline and colors", () => {
    expect(parseRich("{purple}VIDEOBOARD{/} | Playlist")).toEqual([{ text: "VIDEOBOARD", color: "purple" }, { text: " | Playlist" }]);
    expect(parseRich("a **b *c*** __d__")).toEqual([
      { text: "a " },
      { text: "b ", bold: true },
      { text: "c", bold: true, italic: true },
      { text: " " },
      { text: "d", underline: true },
    ]);
    expect(parseRich("{bg:red}{yellow}LIVE{/}{/}")).toEqual([{ text: "LIVE", highlight: "red", color: "yellow" }]);
  });
  it("shows unknown or unclosed markers as typed", () => {
    expect(parseRich("2 * 3 = 6")).toEqual([{ text: "2 * 3 = 6" }]);
    expect(parseRich("{pink}x{/}")).toEqual([{ text: "{pink}x{/}" }]);
    expect(parseRich("**open")).toEqual([{ text: "**open" }]);
  });
  it("gives plain text without markers", () => {
    expect(plainText("{red}**BAND**{/} | Fight Song")).toBe("BAND | Fight Song");
  });
});

describe("applyFormat and clearFormat", () => {
  it("wraps the selection and keeps it selected", () => {
    expect(applyFormat("BAND | Fight", 0, 4, { color: "red" })).toEqual({ text: "{red}BAND{/} | Fight", start: 5, end: 9 });
    expect(applyFormat("hello", 0, 0, "bold").text).toBe("**hello**");
  });
  it("clears markers in the selection or everywhere", () => {
    expect(clearFormat("**a** {red}b{/}", 0, 0).text).toBe("a b");
    expect(clearFormat("**a** **b**", 0, 5).text).toBe("a **b**");
  });
});
