"use client";

// Spreadsheet-style cells. Each cell keeps a local draft while focused and commits on blur
// or Enter, so remote updates show immediately in cells nobody is typing in.
import { useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent } from "react";
import { RichText } from "@/components/RichText";
import { applyFormat, clearFormat, type Format } from "@/lib/rich-text";

/** Focus the cell at a row index and column key, if it exists. */
export function focusCell(row: number, col: string) {
  const el = document.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`);
  el?.focus();
  if ((el instanceof HTMLInputElement && el.type === "text") || el instanceof HTMLTextAreaElement) el.select();
  return Boolean(el);
}

// Focus rings are inset so they are never clipped by neighbouring cells or the scroll container.
const cellClass =
  "block w-full min-w-0 rounded-md bg-transparent px-2 py-1.5 leading-snug outline-none transition-[background-color,box-shadow] duration-150 hover:bg-black/[0.03] focus:bg-bg focus:shadow-[inset_0_0_0_2px_var(--accent)] disabled:cursor-default disabled:hover:bg-transparent dark:hover:bg-white/[0.04]";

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
  /** Wraps long text and grows to fit; Shift+Enter adds a line break. */
  multiline?: boolean;
  /** Shows inline formatting (bold, colors...) when not editing. Implies multiline. ⌘B/⌘I/⌘U format the selection. */
  rich?: boolean;
};

export function TextCell({ value, onCommit, row, col, label, disabled, type = "text", placeholder, className = "", multiline = false, rich = false }: TextCellProps) {
  if (rich) multiline = true;
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const cancelled = useRef(false);
  // The value when editing began: if the draft still equals it, nothing was typed, so don't save
  // (the saved or computed value may have changed underneath, e.g. a start time).
  const atFocus = useRef(value);

  function commit() {
    setEditing(false);
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    if (draft === value || draft === atFocus.current) return;
    if (onCommit(draft) === false) {
      // Flash the cell red; it has already reverted to the saved value.
      setInvalid(true);
      setTimeout(() => setInvalid(false), 1500);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (rich && (e.metaKey || e.ctrlKey) && e.currentTarget instanceof HTMLTextAreaElement) {
      const format = ({ b: "bold", i: "italic", u: "underline" } as const)[e.key.toLowerCase() as "b" | "i" | "u"];
      if (format) {
        e.preventDefault();
        formatTextarea(e.currentTarget, format);
        return;
      }
    }
    if (e.key === "Enter" && multiline && (e.shiftKey || e.altKey)) return; // newline
    if (e.key === "Enter") {
      e.preventDefault();
      if (!focusCell(e.shiftKey ? row - 1 : row + 1, col)) e.currentTarget.blur();
    } else if (e.key === "Escape") {
      cancelled.current = true;
      e.currentTarget.blur();
    }
  }

  if (rich && !editing)
    return (
      <div
        data-cell={`${row}:${col}`}
        role="textbox"
        aria-label={label}
        aria-readonly={disabled || undefined}
        tabIndex={disabled ? -1 : 0}
        onFocus={() => {
          if (disabled) return;
          atFocus.current = value;
          setDraft(value);
          setEditing(true);
          setInvalid(false);
        }}
        className={`${cellClass} min-h-8 cursor-text whitespace-pre-wrap ${disabled ? "cursor-default" : ""} ${invalid ? "bg-live/10 shadow-[inset_0_0_0_2px_var(--live)]" : ""} ${className}`}
      >
        {value ? <RichText value={value} /> : <span className="text-faint">{placeholder}</span>}
      </div>
    );

  if (multiline)
    return (
      <AutoTextarea
        autoFocus={rich}
        data-rich={rich || undefined}
        data-cell={`${row}:${col}`}
        aria-label={label}
        value={editing ? draft : value}
        placeholder={placeholder}
        disabled={disabled}
        onFocus={() => {
          if (!rich) atFocus.current = value;
          setDraft(value);
          setEditing(true);
          setInvalid(false);
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
        className={`${cellClass} resize-none overflow-hidden whitespace-pre-wrap ${invalid ? "bg-live/10 shadow-[inset_0_0_0_2px_var(--live)]" : ""} ${className}`}
      />
    );

  return (
    <input
      data-cell={`${row}:${col}`}
      aria-label={label}
      type={type}
      value={editing ? draft : value}
      placeholder={placeholder}
      disabled={disabled}
      onFocus={() => {
        atFocus.current = value;
        setDraft(value);
        setEditing(true);
        setInvalid(false);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      className={`${cellClass} ${invalid ? "bg-live/10 shadow-[inset_0_0_0_2px_var(--live)]" : ""} ${className}`}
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

/** A one-row textarea that grows with its content, so long cell text wraps like a spreadsheet. */
function AutoTextarea(props: ComponentProps<"textarea">) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [props.value]);
  return <textarea ref={ref} rows={1} {...props} />;
}

/**
 * Applies a format to the focused rich cell's selection, going through the native value setter
 * so React sees the change as typing.
 */
export function formatTextarea(el: HTMLTextAreaElement, format: Format | "clear") {
  const { selectionStart: start, selectionEnd: end, value } = el;
  const next = format === "clear" ? clearFormat(value, start, end) : applyFormat(value, start, end, format);
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, next.text);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.setSelectionRange(next.start, next.end);
}

/** The rich cell being edited, if any. */
export function activeRichCell(): HTMLTextAreaElement | null {
  const el = document.activeElement;
  return el instanceof HTMLTextAreaElement && el.dataset.rich ? el : null;
}
