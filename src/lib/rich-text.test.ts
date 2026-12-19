import { describe, expect, it } from "vitest";
import { applyFormat, clearFormat, parseRich, normalizeUrl, plainText } from "./rich-text";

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

describe("rich text extras", () => {
  it("parses sizes, links and images, and only allows http(s)", () => {
    expect(parseRich("{big}Hi{/} [site](https://x.com/a) ![logo](http://x.com/l.png)")).toEqual([
      { text: "Hi", size: "big" },
      { text: " " },
      { text: "site", href: "https://x.com/a" },
      { text: " " },
      { text: "logo", href: "http://x.com/l.png", image: true },
    ]);
    expect(parseRich("[x](javascript:alert(1))")).toEqual([{ text: "[x](javascript:alert(1))" }]);
    expect(plainText("Go to [our site](https://x.com)")).toBe("Go to our site");
  });

  it("normalizes urls", () => {
    expect(normalizeUrl("example.com/a")).toBe("https://example.com/a");
    expect(normalizeUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeUrl("two words")).toBeNull();
  });

  it("inserts links and changes case around markers", () => {
    expect(applyFormat("see docs", 4, 8, { link: "https://d.io" }).text).toBe("see [docs](https://d.io)");
    expect(applyFormat("a **bold** word {red}x{/}", 0, 25, { case: "upper" }).text).toBe("A **BOLD** WORD {red}X{/}");
    expect(applyFormat("hello big world", 0, 15, { case: "title" }).text).toBe("Hello Big World");
    expect(applyFormat("x", 0, 1, { size: "small" }).text).toBe("{small}x{/}");
  });

  it("toggles list markers on the selected lines", () => {
    expect(applyFormat("one\ntwo\nthree", 0, 7, "list").text).toBe("- one\n- two\nthree");
    expect(applyFormat("- one\n- two", 0, 11, "list").text).toBe("one\ntwo");
  });
});
