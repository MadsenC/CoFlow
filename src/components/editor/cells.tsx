"use client";

// Spreadsheet-style cells. Each cell keeps a local draft while focused and commits on blur
// or Enter, so remote updates show immediately in cells nobody is typing in.
import { useRef, useState, type KeyboardEvent } from "react";

/** Focus the cell at a row index and column key, if it exists. */
export function focusCell(row: number, col: string) {
  const el = document.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`);
  el?.focus();
  if (el instanceof HTMLInputElement && el.type === "text") el.select();
  return Boolean(el);
}

const cellClass =
  "w-full min-w-0 bg-transparent px-2 py-1.5 outline-none focus:bg-surface-3 focus:ring-2 focus:ring-accent rounded-sm disabled:cursor-default";

type TextCellProps = {
  value: string;
  /** Return false to reject the draft (it flashes red and reverts). */
  onCommit: (next: string) => boolean | void;
  row: number;
  col: string;
  label: string;
  disabled?: boolean;
  type?: "text" | "number" | "time";
  placeholder?: string;
  className?: string;
};

export function TextCell({ value, onCommit, row, col, label, disabled, type = "text", placeholder, className = "" }: TextCellProps) {
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const cancelled = useRef(false);

  function commit() {
    setEditing(false);
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    if (draft === value) return;
    if (onCommit(draft) === false) {
      // Flash the cell red; it has already reverted to the saved value.
      setInvalid(true);
      setTimeout(() => setInvalid(false), 1500);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!focusCell(e.shiftKey ? row - 1 : row + 1, col)) e.currentTarget.blur();
    } else if (e.key === "Escape") {
      cancelled.current = true;
      e.currentTarget.blur();
    }
  }

  return (
    <input
      data-cell={`${row}:${col}`}
      aria-label={label}
      type={type}
      value={editing ? draft : value}
      placeholder={placeholder}
      disabled={disabled}
      onFocus={() => {
        setDraft(value);
        setEditing(true);
        setInvalid(false);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      className={`${cellClass} ${invalid ? "bg-live/10 ring-2 ring-live" : ""} ${className}`}
    />
  );
}

type SelectCellProps = {
  value: string;
  options: string[];
  onCommit: (next: string) => void;
  row: number;
  col: string;
  label: string;
  disabled?: boolean;
};

export function SelectCell({ value, options, onCommit, row, col, label, disabled }: SelectCellProps) {
  // Keep a value that was removed from the options visible rather than silently blanking it.
  const choices = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <select
      data-cell={`${row}:${col}`}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onCommit(e.target.value)}
      className={`${cellClass} appearance-none`}
    >
      <option value="" />
      {choices.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}
