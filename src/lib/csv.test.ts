import { describe, expect, it } from "vitest";
import { parseCsv, planImport, toCsv } from "./csv";
import { parseDuration } from "./timing";

describe("csv", () => {
  it("round-trips quotes, commas and newlines", () => {
    const rows = [
      ["Item", "Notes"],
      ['Say "hi"', "a, b\nc"],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });

  it("neutralises spreadsheet formulas but keeps negative numbers", () => {
    expect(toCsv([["=SUM(A1)", "-1:00", "@x"]])).toBe("'=SUM(A1),-1:00,'@x\r\n");
  });

  it("skips blank lines and a BOM", () => {
    expect(parseCsv("\uFEFFa,b\r\n\r\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("maps headers onto rundown rows", () => {
    const plan = planImport(
      parseCsv("#,Type,Title,Duration,Start,Notes,Camera\n1,Segment,Opening,,,,\n2,,Welcome,1:30,7:00 PM,Host on stage,Cam 1\n"),
      parseDuration,
    );
    expect(plan.extraColumns).toEqual(["Camera"]);
    expect(plan.rows).toEqual([
      { kind: "header", title: "Opening", duration_seconds: 0, notes: "", cells: {} },
      { kind: "item", title: "Welcome", duration_seconds: 90, notes: "Host on stage", cells: { Camera: "Cam 1" } },
    ]);
  });
});
