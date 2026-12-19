import { describe, expect, it } from "vitest";
import { eventObjectPath, fileKind, formatBytes, isEventPath, safeObjectName } from "./event-files";

describe("safeObjectName", () => {
  it("keeps safe characters and replaces the rest", () => {
    expect(safeObjectName("Run of Show (v2).pdf")).toBe("Run-of-Show-v2-.pdf");
    expect(safeObjectName("Café logo.png")).toBe("Cafe-logo.png");
  });
  it("never returns an empty or hidden name", () => {
    expect(safeObjectName("???")).toBe("file");
    expect(safeObjectName("..secret")).toBe("secret");
  });
  it("keeps the extension when trimming long names", () => {
    const name = safeObjectName(`${"a".repeat(300)}.docx`);
    expect(name.length).toBe(120);
    expect(name.endsWith(".docx")).toBe(true);
  });
});

describe("event paths", () => {
  it("builds and checks paths inside an event", () => {
    const path = eventObjectPath("ws", "p1", "Plot.pdf", "abc");
    expect(path).toBe("ws/p1/abc-Plot.pdf");
    expect(isEventPath(path, "ws", "p1")).toBe(true);
    expect(isEventPath(path, "ws", "p2")).toBe(false);
    expect(isEventPath("ws/p1/../p2/x", "ws", "p1")).toBe(false);
  });
});

describe("formatBytes", () => {
  it("formats sizes", () => {
    expect(formatBytes(12)).toBe("12 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(20 * 1024 * 1024)).toBe("20 MB");
  });
});

describe("fileKind", () => {
  it("groups by mime and extension", () => {
    expect(fileKind("image/png", "a.png")).toBe("image");
    expect(fileKind("", "budget.xlsx")).toBe("sheet");
    expect(fileKind("application/pdf", "x")).toBe("pdf");
    expect(fileKind("", "notes.bin")).toBe("other");
  });
});
