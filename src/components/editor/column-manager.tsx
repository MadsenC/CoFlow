"use client";

// Panel to add, rename, retype, hide, reorder and delete a rundown's custom columns.
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useState } from "react";
import { Button, Input, Select } from "@/components/ui";
import type { ColumnType } from "@/lib/database.types";
import { dropdownOptions, type ColumnPatch, type EditorColumn } from "./rundown-state";
import { verticalOnly } from "./dnd";

export const COLUMN_TYPE_LABELS: Record<ColumnType, string> = {
  text: "Text",
  number: "Number",
  time: "Preset time",
  person: "Person",
  dropdown: "Dropdown",
  timestamp: "Timestamp",
  over_under: "Over/Under",
};

type Props = {
  columns: EditorColumn[];
  editable: boolean;
  onAdd: (name: string, type: ColumnType) => void;
  onPatch: (id: string, patch: ColumnPatch) => void;
  onDelete: (column: EditorColumn) => void;
  onMove: (from: number, to: number) => void;
  onClose: () => void;
};

const TYPE_HINTS: Partial<Record<ColumnType, string>> = {
  time: "A fixed clock time you type in.",
  timestamp: "Click a cell to stamp the current time.",
  over_under: "Filled in from logged run times when you call the show.",
};

export function ColumnManager({ columns, editable, onAdd, onPatch, onDelete, onMove, onClose }: Props) {
  const [name, setName] = useState("");
  const [type, setType] = useState<ColumnType>("text");
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    onMove(
      columns.findIndex((c) => c.id === active.id),
      columns.findIndex((c) => c.id === over.id),
    );
  }

  return (
    <aside aria-label="Columns" className="flex h-full w-full flex-col overflow-hidden border-l border-line bg-surface shadow-2xl shadow-black/15">
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <div>
          <h2 className="font-semibold">Columns</h2>
          <p className="mt-0.5 text-xs text-muted">Title, duration, start and notes are built in. Drag to reorder.</p>
        </div>
        <button onClick={onClose} aria-label="Close columns" className="flex size-8 items-center justify-center rounded-full text-muted hover:bg-surface-3 hover:text-fg">
          ✕
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">

      <DndContext id="rundown-columns" sensors={sensors} collisionDetection={closestCenter} modifiers={[verticalOnly]} onDragEnd={onDragEnd}>
        <SortableContext items={columns.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-2">
            {columns.map((c) => (
              <ColumnRow key={c.id} column={c} editable={editable} onPatch={onPatch} onDelete={onDelete} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {columns.length === 0 && <p className="text-sm text-muted">No custom columns yet.</p>}
      </div>

      {editable && (
        <form
          className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onAdd(name.trim(), type);
            setName("");
          }}
        >
          <Input aria-label="New column name" placeholder="New column" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1" />
          <Select aria-label="New column type" value={type} onChange={(e) => setType(e.target.value as ColumnType)} className="w-36 shrink-0">
            {Object.entries(COLUMN_TYPE_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
          <Button type="submit" className="shrink-0">
            Add
          </Button>
          {TYPE_HINTS[type] && <p className="w-full text-xs text-muted">{TYPE_HINTS[type]}</p>}
        </form>
      )}
    </aside>
  );
}

function ColumnRow({
  column,
  editable,
  onPatch,
  onDelete,
}: {
  column: EditorColumn;
  editable: boolean;
  onPatch: Props["onPatch"];
  onDelete: Props["onDelete"];
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: column.id,
    disabled: !editable,
  });
  const options = dropdownOptions(column);

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`rounded-md border border-line bg-surface p-2 ${isDragging ? "relative z-10 shadow-md" : ""}`}
    >
      <div className="flex items-center gap-2">
        {editable && (
          <button
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Reorder ${column.name}`}
            className="shrink-0 cursor-grab touch-none px-1 text-faint hover:text-fg"
          >
            ⠿
          </button>
        )}
        <Input
          key={column.name}
          aria-label="Column name"
          defaultValue={column.name}
          maxLength={80}
          disabled={!editable}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== column.name) onPatch(column.id, { name: v });
            else e.target.value = column.name;
          }}
          className="min-w-0 flex-1 py-1"
        />
        <Select
          aria-label={`${column.name} type`}
          value={column.type}
          disabled={!editable}
          onChange={(e) => onPatch(column.id, { type: e.target.value as ColumnType })}
          className="w-32 shrink-0 py-1"
        >
          {Object.entries(COLUMN_TYPE_LABELS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
        <label className="flex shrink-0 items-center gap-1 text-xs text-muted">
          <input
            type="checkbox"
            checked={!column.hidden}
            disabled={!editable}
            onChange={(e) => onPatch(column.id, { hidden: !e.target.checked })}
          />
          Show
        </label>
        {editable && (
          <button
            onClick={() => onDelete(column)}
            aria-label={`Delete ${column.name}`}
            className="shrink-0 px-1 text-faint hover:text-live"
          >
            ✕
          </button>
        )}
      </div>
      {column.type === "dropdown" && (
        <Input
          key={options.join("\n")}
          aria-label={`${column.name} choices`}
          placeholder="Choices, separated by commas"
          defaultValue={options.join(", ")}
          disabled={!editable}
          onBlur={(e) => {
            const next = [...new Set(e.target.value.split(",").map((s) => s.trim()).filter(Boolean))];
            if (next.join("\n") !== options.join("\n")) onPatch(column.id, { options: next });
          }}
          className="mt-2 w-full py-1 text-xs"
        />
      )}
    </li>
  );
}
