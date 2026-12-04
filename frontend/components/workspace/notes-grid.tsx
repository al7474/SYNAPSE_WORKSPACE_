"use client";

import { Button } from "@/components/ui/button";
import { NoteCard } from "@/components/workspace/note-card";
import { useNoteReordering } from "@/hooks/use-note-reordering";
import type { Note, NoteReorder } from "@/types/workspace";
import { GripVertical, Plus } from "lucide-react";

type NotesGridProps = {
  notes: Note[];
  isLoading: boolean;
  canEditBoard: boolean;
  canReorderNotes: boolean;
  isCreating: boolean;
  onSelectNote: (noteId: string) => void;
  onCreateNote: () => void | Promise<void>;
  onReorderNote: (reorder: NoteReorder) => void;
};

export function NotesGrid({
  notes,
  isLoading,
  canEditBoard,
  canReorderNotes,
  isCreating,
  onSelectNote,
  onCreateNote,
  onReorderNote,
}: NotesGridProps) {
  const reordering = useNoteReordering({ notes, canReorderNotes, onReorderNote });
  const draggedNote = reordering.draggedNoteId
    ? notes.find((note) => note.id === reordering.draggedNoteId) ?? null
    : null;
  const remainingNotes = draggedNote
    ? notes.filter((note) => note.id !== draggedNote.id)
    : [];
  const dropTargetNote =
    reordering.dropIndex === null
      ? null
      : remainingNotes[reordering.dropIndex] ||
        remainingNotes[remainingNotes.length - 1] ||
        null;
  const dropTargetPosition =
    reordering.dropIndex === remainingNotes.length ? "after" : "before";

  return (
    <div className="min-w-0 workspace-surface-enter">
      <div
        data-testid="note-drag-status"
        role="status"
        aria-live="polite"
        className={[
          "mb-3 flex min-h-8 items-center justify-between gap-3 px-3 py-2 text-micro uppercase tracking-label text-muted-foreground",
          draggedNote || canReorderNotes
            ? "border border-overlay/10"
            : "invisible border border-transparent",
        ].join(" ")}
      >
        {draggedNote ? (
          <>
            <span className="flex min-w-0 items-center gap-2">
              <GripVertical size={14} aria-hidden="true" />
              <span className="truncate">Moving: {draggedNote.title || "Untitled"}</span>
            </span>
            <span className="shrink-0">
              {reordering.dropIndex === null
                ? "Move over the board to choose a position"
                : `Drop at position ${reordering.dropIndex + 1} of ${notes.length}`}
            </span>
          </>
        ) : canReorderNotes ? (
          <span id="note-reorder-instructions">
            Drag a note by its grip to reorder. Use arrow keys on the grip for precise moves.
          </span>
        ) : (
          <span />
        )}
      </div>

      <div
        ref={reordering.gridRef}
        className={[
          "grid grid-cols-[repeat(auto-fill,minmax(13.75rem,1fr))] gap-4",
          reordering.isPointerActive && "select-none",
        ].filter(Boolean).join(" ")}
        data-testid="notes-grid"
        onPointerMove={reordering.handlePointerMove}
        onPointerUp={reordering.handlePointerUp}
        onPointerCancel={reordering.resetDragState}
      >
        {!isLoading && canEditBoard && (
          <Button
            variant="unstyled"
            type="button"
            data-testid="create-note"
            className="grid aspect-square min-h-45 place-items-center border border-dashed border-overlay/10 bg-transparent text-muted-foreground hover:border-subtle"
            onClick={() => void onCreateNote()}
            disabled={isCreating}
          >
            <div className="text-center">
              <Plus size={24} className="mx-auto mb-2" aria-hidden="true" />
              <p className="text-label uppercase tracking-label-lg">
                {isCreating ? "Creating..." : "Create New Note"}
              </p>
            </div>
          </Button>
        )}

        {isLoading && (
          <p className="text-xs uppercase tracking-label-lg text-muted-foreground">
            Loading notes...
          </p>
        )}

        {!isLoading &&
          notes.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              isDragged={reordering.draggedNoteId === note.id}
              isDropTarget={dropTargetNote?.id === note.id}
              dropTargetPosition={dropTargetPosition}
              isSettling={reordering.settlingNoteId === note.id}
              canReorder={canReorderNotes}
              onSelect={onSelectNote}
              onPointerDown={reordering.handlePointerDown}
              onReorderKeyDown={reordering.handleReorderKeyDown}
            />
          ))}
      </div>
    </div>
  );
}
