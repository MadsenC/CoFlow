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
  time: "Time",
  person: "Person",
  dropdown: "Dropdown",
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
    <aside aria-label="Columns" className="w-full max-w-md rounded-lg border border-neutral-200 bg-white p-4 shadow-lg">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Columns</h2>
        <button onClick={onClose} className="text-sm text-neutral-500 hover:text-neutral-900">
          Close
        </button>
      </div>
      <p className="mb-3 text-xs text-neutral-500">Title, duration, start and notes are built in. Drag to reorder.</p>

      <DndContext id="rundown-columns" sensors={sensors} collisionDetection={closestCenter} modifiers={[verticalOnly]} onDragEnd={onDragEnd}>
        <SortableContext items={columns.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-2">
            {columns.map((c) => (
              <ColumnRow key={c.id} column={c} editable={editable} onPatch={onPatch} onDelete={onDelete} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {columns.length === 0 && <p className="text-sm text-neutral-500">No custom columns yet.</p>}

      {editable && (
        <form
          className="mt-4 flex gap-2 border-t border-neutral-200 pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onAdd(name.trim(), type);
            setName("");
          }}
        >
          <Input aria-label="New column name" placeholder="New column" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="flex-1" />
          <Select aria-label="New column type" value={type} onChange={(e) => setType(e.target.value as ColumnType)}>
            {Object.entries(COLUMN_TYPE_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
          <Button type="submit">Add</Button>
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
      className={`rounded-md border border-neutral-200 bg-white p-2 ${isDragging ? "relative z-10 shadow-md" : ""}`}
    >
      <div className="flex items-center gap-2">
        {editable && (
          <button
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Reorder ${column.name}`}
            className="cursor-grab touch-none px-1 text-neutral-400 hover:text-neutral-700"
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
          className="py-1"
        >
          {Object.entries(COLUMN_TYPE_LABELS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-1 text-xs text-neutral-600">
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
            className="px-1 text-neutral-400 hover:text-red-600"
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
