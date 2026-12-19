import { describe, expect, it } from "vitest";
import { flattenPresence, initials } from "./presence";

describe("flattenPresence", () => {
  it("keeps one entry per person, latest tab wins, me first", () => {
    const peers = flattenPresence(
      {
        u2: [
          { userId: "u2", name: "Zed", focus: null, onlineAt: "2026-01-01T00:00:00Z" },
          { userId: "u2", name: "Zed", focus: { itemId: "i", field: null }, onlineAt: "2026-01-01T00:01:00Z" },
        ],
        u1: [{ userId: "u1", name: "Me", focus: null, onlineAt: "2026-01-01T00:00:00Z" }],
        u3: [{ userId: "u3", name: "Amy", focus: null, onlineAt: "2026-01-01T00:00:00Z" }],
      },
      "u1",
    );
    expect(peers.map((p) => p.name)).toEqual(["Me", "Amy", "Zed"]);
    expect(peers[0].isMe).toBe(true);
    expect(peers[2].focus).toEqual({ itemId: "i", field: null });
  });
});

describe("initials", () => {
  it("handles names and emails", () => {
    expect(initials("Ada Lovelace")).toBe("AL");
    expect(initials("ada.l@example.com")).toBe("AL");
    expect(initials("")).toBe("?");
  });
});
