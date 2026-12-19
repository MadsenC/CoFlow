import { describe, expect, it } from "vitest";
import { eventObjectPath, isEventPath, safeObjectName } from "./event-files";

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
