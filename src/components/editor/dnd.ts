import type { Modifier } from "@dnd-kit/core";

/** Lock dragging to the vertical axis (rows and the column list only move up and down). */
export const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });
