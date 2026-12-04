"use client";

import type { CSSProperties, KeyboardEvent, Ref } from "react";
import { GripVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import type {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import type { Note } from "@/types/workspace";

type NoteCardProps = {
  note: Note;
  isDragged: boolean;
  isDropTarget: boolean;
  dropTargetPosition: "before" | "after";
  canReorder: boolean;
  isOverlay?: boolean;
  style?: CSSProperties;
  nodeRef?: Ref<HTMLElement>;
  dragHandleRef?: Ref<HTMLButtonElement>;
  dragHandleAttributes?: DraggableAttributes;
  dragHandleListeners?: DraggableSyntheticListeners;
  onSelect: (noteId: string) => void;
  onReorderKeyDown?: (event: KeyboardEvent<HTMLButtonElement>, noteId: string) => void;
};

export function NoteCard({
  note,
  isDragged,
  isDropTarget,
  dropTargetPosition,
  canReorder,
  isOverlay = false,
  style,
  nodeRef,
  dragHandleRef,
  dragHandleAttributes,
  dragHandleListeners,
  onSelect,
  onReorderKeyDown,
}: NoteCardProps) {
  const preview = (note.content || "No content yet").replace(/\s+/g, " ").trim().slice(0, 160);
  const isIndexed = !note.embeddingPending;

  return (
    <article
      data-testid={isOverlay ? undefined : "note-card"}
      data-note-id={isOverlay ? undefined : note.id}
      ref={nodeRef}
      style={style}
      className={[
        "relative aspect-square min-h-45 min-w-0",
        isOverlay && "note-card-drag-overlay",
      ].filter(Boolean).join(" ")}
    >
      <Button
        variant="unstyled"
        type="button"
        className={[
          "flex h-full w-full flex-col overflow-hidden border p-4.25 text-left transition-[transform,opacity,box-shadow,border-color] duration-200 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
          "border-overlay/10 bg-card-translucent/40 hover:border-subtle",
          isDropTarget && "border-primary bg-primary/5 shadow-card-inset",
          isDragged && "pointer-events-none border-dashed border-primary bg-secondary opacity-25",
          isOverlay && "border-primary/70 bg-card shadow-card-lift",
        ].filter(Boolean).join(" ")}
        onClick={() => onSelect(note.id)}
      >
        <div className="flex min-w-0 items-start justify-between gap-3 pr-9">
          <Heading level={3} className="min-w-0 truncate text-xs uppercase tracking-caps text-foreground">
            {note.title || "Untitled"}
          </Heading>
          <span
            className={isIndexed ? "mt-0.5 h-3 w-3 shrink-0 bg-success-strong" : "mt-0.5 h-3 w-3 shrink-0 bg-danger"}
            aria-label={isIndexed ? "Indexed note" : "Note indexing pending"}
          />
        </div>

        <p className="mt-3 line-clamp-4 text-xs leading-title text-muted-foreground">
          {preview}
          {(note.content || "").length > 160 ? "..." : ""}
        </p>
        <div className="mt-auto flex items-center justify-between border-t border-overlay/10 pt-3.25 text-micro uppercase tracking-label-sm text-muted-foreground">
          <span>{note.embeddingPending ? "Index pending" : "Updated recently"}</span>
          <span>
            {note.semanticScore !== null && note.semanticScore !== undefined
              ? `${(note.semanticScore * 100).toFixed(1)}%`
              : ""}
          </span>
        </div>
      </Button>

      {isDropTarget && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-3 z-10 border border-primary/40 bg-background px-2 py-1 text-micro uppercase tracking-label text-primary"
        >
          Drop {dropTargetPosition}
        </span>
      )}

      {canReorder && (
        <Button
          variant="unstyled"
          type="button"
          data-testid="note-drag-handle"
          aria-label={`Drag ${note.title || "Untitled"} to reorder`}
          title={`Drag ${note.title || "Untitled"} to reorder`}
          aria-describedby="note-reorder-instructions"
          ref={dragHandleRef}
          {...dragHandleAttributes}
          {...dragHandleListeners}
          onKeyDown={
            onReorderKeyDown
              ? (event) => onReorderKeyDown(event, note.id)
              : undefined
          }
          className={[
            "absolute right-2 top-2 z-10 grid h-8 w-8 touch-none select-none place-items-center border border-overlay/20 bg-background text-muted-foreground cursor-grab hover:border-primary hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary active:cursor-grabbing",
            isDragged && "border-primary bg-secondary text-primary",
          ].filter(Boolean).join(" ")}
        >
          <GripVertical size={18} aria-hidden="true" />
        </Button>
      )}
    </article>
  );
}
