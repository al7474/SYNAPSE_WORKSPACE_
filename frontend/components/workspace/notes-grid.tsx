"use client";

import { useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  closestCenter,
  DndContext,
  DragOverlay,
  useDroppable,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  rectSortingStrategy,
  SortableContext,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@/components/ui/button";
import { NoteCard } from "@/components/workspace/note-card";
import { NoteImportDialog } from "@/components/workspace/note-import-dialog";
import { useNoteReordering } from "@/hooks/use-note-reordering";
import type { NoteImportSource } from "@/lib/notes-api";
import type { Note, NoteReorder } from "@/types/workspace";
import { FileUp, GripVertical, Plus, Trash2 } from "lucide-react";

type NotesGridProps = {
  notes: Note[];
  isLoading: boolean;
  canEditBoard: boolean;
  canReorderNotes: boolean;
  isCreating: boolean;
  isImporting: boolean;
  onSelectNote: (noteId: string) => void;
  onCreateNote: () => void | Promise<void>;
  onImportNote: (source: NoteImportSource) => Promise<boolean>;
  onReorderNote: (reorder: NoteReorder) => void;
  onRequestDeleteNote: (noteId: string) => void;
};

type SortableNoteCardProps = {
  note: Note;
  canReorder: boolean;
  activeNoteId: string | null;
  overNoteId: string | null;
  dropTargetPosition: "before" | "after";
  onSelectNote: (noteId: string) => void;
  onReorderKeyDown: (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    noteId: string
  ) => void;
};

function SortableNoteCard({
  note,
  canReorder,
  activeNoteId,
  overNoteId,
  dropTargetPosition,
  onSelectNote,
  onReorderKeyDown,
}: SortableNoteCardProps) {
  const {
    attributes,
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id: note.id, disabled: !canReorder });

  return (
    <NoteCard
      note={note}
      isDragged={isDragging}
      isDropTarget={overNoteId === note.id && activeNoteId !== note.id}
      dropTargetPosition={dropTargetPosition}
      canReorder={canReorder}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      nodeRef={setNodeRef}
      dragHandleRef={setActivatorNodeRef}
      dragHandleAttributes={attributes}
      dragHandleListeners={listeners}
      onSelect={onSelectNote}
      onReorderKeyDown={onReorderKeyDown}
    />
  );
}

const DELETE_NOTE_DROPZONE_ID = "delete-note-dropzone";

function DeleteNoteDropZone() {
  const { isOver, setNodeRef } = useDroppable({ id: DELETE_NOTE_DROPZONE_ID });

  return (
    <div
      ref={setNodeRef}
      data-testid="note-delete-dropzone"
      role="status"
      className={[
        "mb-4 flex min-h-16 items-center justify-center gap-2 border border-dashed px-4 py-3 text-label uppercase tracking-label-lg transition-colors",
        isOver
          ? "border-danger bg-danger/10 text-danger-foreground"
          : "border-danger/40 text-muted-foreground",
      ].join(" ")}
    >
      <Trash2 size={16} aria-hidden="true" />
      <span>Drop here to delete — you will confirm first</span>
    </div>
  );
}

export function NotesGrid({
  notes,
  isLoading,
  canEditBoard,
  canReorderNotes,
  isCreating,
  isImporting,
  onSelectNote,
  onCreateNote,
  onImportNote,
  onReorderNote,
  onRequestDeleteNote,
}: NotesGridProps) {
  const reordering = useNoteReordering({ notes, onReorderNote });
  const [isImportOpen, setIsImportOpen] = useState(false);
  const noteIds = useMemo(() => notes.map((note) => note.id), [notes]);
  const overIndex = notes.findIndex((note) => note.id === reordering.overNoteId);
  const dropTargetPosition = reordering.overNoteId
    ? reordering.getDropPosition(reordering.overNoteId)
    : "before";
  const handleDragEnd = (event: DragEndEvent) => {
    if (event.over?.id === DELETE_NOTE_DROPZONE_ID) {
      reordering.handleDragCancel();
      onRequestDeleteNote(String(event.active.id));
      return;
    }

    reordering.handleDragEnd(event);
  };

  return (
    <DndContext
      sensors={reordering.sensors}
      collisionDetection={closestCenter}
      onDragStart={reordering.handleDragStart}
      onDragOver={reordering.handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={reordering.handleDragCancel}
    >
      <div className="min-w-0 workspace-surface-enter">
        {reordering.activeNote && <DeleteNoteDropZone />}
        <div
          data-testid="note-drag-status"
          role="status"
          aria-live="polite"
          className={[
            "mb-3 flex min-h-8 items-center justify-between gap-3 px-3 py-2 text-micro uppercase tracking-label text-muted-foreground",
            reordering.activeNote || canReorderNotes
              ? "border border-overlay/10"
              : "invisible border border-transparent",
          ].join(" ")}
        >
          {reordering.activeNote ? (
            <>
              <span className="flex min-w-0 items-center gap-2">
                <GripVertical size={14} aria-hidden="true" />
                <span className="truncate">
                  Moving: {reordering.activeNote.title || "Untitled"}
                </span>
              </span>
              <span className="shrink-0">
                {reordering.overNoteId === DELETE_NOTE_DROPZONE_ID
                  ? "Release to request deletion"
                  : reordering.overNoteId
                  ? `Drop at position ${overIndex + 1} of ${notes.length}`
                  : "Move over the board to choose a position"}
              </span>
            </>
          ) : canReorderNotes ? (
            <span id="note-reorder-instructions">
              Drag a note by its grip to reorder. Use the arrow keys on a grip to move notes precisely.
            </span>
          ) : (
            <span />
          )}
        </div>

        <SortableContext items={noteIds} strategy={rectSortingStrategy}>
          <div
            className={[
              "grid grid-cols-[repeat(auto-fill,minmax(13.75rem,1fr))] gap-4",
              reordering.activeNote && "select-none",
            ].filter(Boolean).join(" ")}
            data-testid="notes-grid"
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

            {!isLoading && canEditBoard && (
              <Button
                variant="unstyled"
                type="button"
                data-testid="import-note"
                className="grid aspect-square min-h-45 place-items-center border border-dashed border-overlay/10 bg-transparent text-muted-foreground hover:border-subtle"
                onClick={() => setIsImportOpen(true)}
                disabled={isImporting}
              >
                <div className="text-center">
                  <FileUp size={24} className="mx-auto mb-2" aria-hidden="true" />
                  <p className="text-label uppercase tracking-label-lg">
                    {isImporting ? "Analyzing..." : "Create from Document"}
                  </p>
                </div>
              </Button>
            )}

            {isLoading &&
              Array.from({ length: 3 }, (_, index) => (
                <div
                  key={index}
                  data-testid="notes-skeleton"
                  aria-hidden="true"
                  className="aspect-square min-h-45 animate-pulse border border-overlay/10 bg-surface-sunken"
                />
              ))}

            {!isLoading && notes.length === 0 && (
              <p className="col-span-full py-6 text-xs uppercase tracking-label-lg text-muted-foreground" role="status">
                {canEditBoard
                  ? "This board has no notes yet. Create the first goal to get started."
                  : "This board has no notes yet."}
              </p>
            )}

            {!isLoading &&
              notes.map((note) => (
                <SortableNoteCard
                  key={note.id}
                  note={note}
                  canReorder={canReorderNotes}
                  activeNoteId={reordering.activeNoteId}
                  overNoteId={reordering.overNoteId}
                  dropTargetPosition={dropTargetPosition}
                  onSelectNote={onSelectNote}
                  onReorderKeyDown={reordering.handleReorderKeyDown}
                />
              ))}
          </div>
        </SortableContext>
      </div>

      {isImportOpen && (
        <NoteImportDialog
          isImporting={isImporting}
          onClose={() => setIsImportOpen(false)}
          onSubmit={onImportNote}
        />
      )}

      <DragOverlay
        dropAnimation={{
          duration: 180,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        }}
      >
        {reordering.activeNote ? (
          <div
            data-testid="note-drag-overlay"
            className="pointer-events-none"
            style={{
              width: reordering.activeCardSize?.width,
              height: reordering.activeCardSize?.height,
            }}
          >
            <NoteCard
              note={reordering.activeNote}
              isDragged={false}
              isDropTarget={false}
              dropTargetPosition="after"
              canReorder={false}
              isOverlay
              onSelect={() => undefined}
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
