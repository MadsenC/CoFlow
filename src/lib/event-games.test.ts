import { describe, expect, it } from "vitest";
import { gameNames, gameSchedule, groupByGame } from "./event-games";

const r = (id: string, game_name: string | null, show_date: string | null) => ({ id, game_name, show_date });

describe("groupByGame", () => {
  it("keeps rundowns without a game in a plain list", () => {
    const { ungrouped, games } = groupByGame([r("a", null, null), r("b", "  ", null)]);
    expect(ungrouped.map((x) => x.id)).toEqual(["a", "b"]);
    expect(games).toEqual([]);
  });

  it("groups by date and name, sorted by date with undated games last", () => {
    const { games } = groupByGame([
      r("1", "vs. Baylor", "2027-10-16"),
      r("2", "Media day", null),
      r("3", "vs. ACU", "2027-08-30"),
      r("4", "VS. BAYLOR", "2027-10-16"),
      r("5", null, "2027-09-06"),
    ]);
    expect(games.map((g) => [g.name, g.date, g.rundowns.map((x) => x.id)])).toEqual([
      ["vs. ACU", "2027-08-30", ["3"]],
      [null, "2027-09-06", ["5"]],
      ["vs. Baylor", "2027-10-16", ["1", "4"]],
      ["Media day", null, ["2"]],
    ]);
  });
});

describe("gameSchedule", () => {
  const rundowns = [r("1", "A", "2027-08-30"), r("2", "B", "2027-10-16"), r("3", "B", "2027-10-16"), r("4", null, null)];
  it("counts games and finds the next date", () => {
    expect(gameSchedule(rundowns, "2027-09-01")).toEqual({ games: 2, next: "2027-10-16", last: "2027-10-16" });
  });
  it("has no next date once the season is over", () => {
    expect(gameSchedule(rundowns, "2027-12-01")).toEqual({ games: 2, next: null, last: "2027-10-16" });
  });
});

it("lists distinct game names", () => {
  expect(gameNames([r("1", "vs. B", null), r("2", "vs. A", null), r("3", "vs. B", null), r("4", null, null)])).toEqual(["vs. A", "vs. B"]);
});
