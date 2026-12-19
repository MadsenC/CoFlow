/**
 * An event can be a single show or a season. Rundowns with a game_name or show_date are grouped into
 * games (or sessions) inside the event; rundowns with neither stay in a plain list.
 */

export type GameFields = { game_name: string | null; show_date: string | null };

export type Game<R> = {
  key: string;
  name: string | null;
  date: string | null;
  rundowns: R[];
};

export const gameKey = (r: GameFields) => `${r.show_date ?? ""}|${(r.game_name ?? "").trim().toLowerCase()}`;

/** Splits rundowns into ungrouped ones and games, games sorted by date (undated last), then name. */
export function groupByGame<R extends GameFields>(rundowns: R[]): { ungrouped: R[]; games: Game<R>[] } {
  const ungrouped: R[] = [];
  const games = new Map<string, Game<R>>();
  for (const r of rundowns) {
    const name = r.game_name?.trim() || null;
    if (!name && !r.show_date) {
      ungrouped.push(r);
      continue;
    }
    const key = gameKey(r);
    const game = games.get(key) ?? { key, name, date: r.show_date, rundowns: [] };
    game.rundowns.push(r);
    games.set(key, game);
  }
  const sorted = [...games.values()].sort((a, b) => {
    if (a.date !== b.date) {
      if (!a.date) return 1;
      if (!b.date) return -1;
      return a.date < b.date ? -1 : 1;
    }
    return (a.name ?? "").localeCompare(b.name ?? "");
  });
  return { ungrouped, games: sorted };
}

/** Summary of an event's games for lists: how many, and the next (or else the last) game date. */
export function gameSchedule(rundowns: GameFields[], today: string): { games: number; next: string | null; last: string | null } {
  const { games } = groupByGame(rundowns);
  const dates = games.map((g) => g.date).filter((d): d is string => !!d);
  return {
    games: games.length,
    next: dates.find((d) => d >= today) ?? null,
    last: dates.length ? dates[dates.length - 1]! : null,
  };
}

/** Distinct game names already used in an event, for suggestions. */
export function gameNames(rundowns: GameFields[]): string[] {
  return [...new Set(rundowns.map((r) => r.game_name?.trim()).filter((n): n is string => !!n))].sort((a, b) => a.localeCompare(b));
}
