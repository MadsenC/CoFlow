// Fractional indexes for row/column order: a move writes one row, never the whole list.
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";

/** Position between two neighbours (null = list start or end). */
export function positionBetween(before: string | null, after: string | null): string {
  return generateKeyBetween(before, after);
}

/** n positions after the last existing one, for appending several rows. */
export function positionsAfter(last: string | null, n: number): string[] {
  return generateNKeysBetween(last, null, n);
}

/** Sort comparator by position. Plain string comparison, never localeCompare. */
export function byPosition(a: { position: string }, b: { position: string }): number {
  return a.position < b.position ? -1 : a.position > b.position ? 1 : 0;
}
