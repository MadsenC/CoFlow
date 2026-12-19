// Which items the show caller and followers care about. Pure functions.
import { byPosition } from "../ordering";

type Cueable = { id: string; kind: "item" | "header"; position: string };

export type CuePointers = {
  /** The item on air now, if any. */
  currentId: string | null;
  /** The item Next will cue (skipping headers), or null at the end. */
  nextId: string | null;
  /** The cueable item before the current one, or null. */
  previousId: string | null;
};

/** Current, next and previous cueable items. Items need not be sorted. */
export function cuePointers(items: Cueable[], currentId: string | null, showStarted: boolean): CuePointers {
  const cueable = items.filter((i) => i.kind === "item").sort(byPosition);
  const index = currentId ? cueable.findIndex((i) => i.id === currentId) : -1;
  if (index === -1) {
    // Not started: Next cues the first item. Ended (or the current item was deleted): nothing.
    return { currentId: null, nextId: showStarted ? null : (cueable[0]?.id ?? null), previousId: null };
  }
  return {
    currentId,
    nextId: cueable[index + 1]?.id ?? null,
    previousId: cueable[index - 1]?.id ?? null,
  };
}

/** True when a key event comes from a text field, where the space bar must type a space. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as HTMLElement).tagName !== "string") return false;
  const el = target as HTMLElement;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}
