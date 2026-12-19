import type { GuestRundown, GuestView } from "@/lib/database.types";

/** Everything a show view needs, for signed-in members and guests alike. */
export type ViewData = {
  view: GuestView | null;
  rundown: Pick<GuestRundown["rundown"], "id" | "name" | "scheduled_start" | "target_end" | "status">;
  projectName: string;
  timeZone: string;
  /** Visible columns, in order. */
  columns: Pick<GuestRundown["columns"][number], "id" | "name" | "type">[];
  /** Items in order. */
  items: (Pick<GuestRundown["items"][number], "id" | "kind" | "title" | "duration_seconds" | "notes" | "cells"> &
    Partial<Pick<GuestRundown["items"][number], "color" | "hard_start" | "title_row" | "floated" | "locked" | "hidden" | "target_seconds" | "hide_time" | "actual_seconds">>)[];
  live: Pick<NonNullable<GuestRundown["live"]>, "current_item_id" | "item_started_at" | "accumulated_offset_seconds"> | null;
  /** Prompter guest links: the column whose text scrolls (null = notes). */
  prompterColumn?: string | null;
  /** Server clock when this was read, ms. Used to correct each device's clock. */
  serverNow: number;
};

export type ViewLoader = () => Promise<ViewData | null>;
