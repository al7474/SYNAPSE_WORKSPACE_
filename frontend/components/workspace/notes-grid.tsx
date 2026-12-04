"use client";

import { Button } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { useLayoutEffect, useRef, useState } from "react";
import { GripVertical, Plus } from "lucide-react";
import type { Note, NoteReorder } from "@/types/workspace";

type NotesGridProps = {
  notes: Note[];
  semanticResults: Note[] | null;
  isLoading: boolean;
  selectedId: string;
  canEditBoard: boolean;
  canReorderNotes: boolean;
  isCreating: boolean;
  onSelectNote: (noteId: string) => void;
  onCreateNote: () => void | Promise<void>;
  onReorderNote: (reorder: NoteReorder) => void;
};

function getDropIndex(
  grid: HTMLDivElement,
  draggedNoteId: string,
  clientX: number,
  clientY: number
): number | null {
  const gridBounds = grid.getBoundingClientRect();

  if (
    clientX < gridBounds.left ||
    clientX > gridBounds.right ||
    clientY < gridBounds.top ||
    clientY > gridBounds.bottom
  ) {
    return null;
  }

  const cardElements = Array.from(
    grid.querySelectorAll<HTMLElement>("[data-note-id]")
  ).filter((card) => card.dataset.noteId !== draggedNoteId);
  const rows: Array<{
    top: number;
    bottom: number;
    cards: Array<{ index: number; bounds: DOMRect }>;
  }> = [];

  cardElements.forEach((card, index) => {
    const bounds = card.getBoundingClientRect();
    let row = rows.find((candidate) => Math.abs(candidate.top - bounds.top) <= 4);

    if (!row) {
      row = { top: bounds.top, bottom: bounds.bottom, cards: [] };
      rows.push(row);
    }

    row.bottom = Math.max(row.bottom, bounds.bottom);
    row.cards.push({ index, bounds });
  });

  for (const row of rows) {
    if (clientY < row.top) {
      return row.cards[0]?.index ?? 0;
    }

    if (clientY <= row.bottom) {
      for (const card of row.cards) {
        if (clientX < card.bounds.left + card.bounds.width / 2) {
          return card.index;
        }
      }

      const lastCard = row.cards[row.cards.length - 1];
      return lastCard ? lastCard.index + 1 : 0;
    }
  }

  return cardElements.length;
}

export function NotesGrid({
  notes,
  semanticResults,
  isLoading,
  selectedId,
  canEditBoard,
  canReorderNotes,
  isCreating,
  onSelectNote,
  onCreateNote,
  onReorderNote,
}: NotesGridProps) {
  const [draggedNoteId, setDraggedNoteId] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [settlingNoteId, setSettlingNoteId] = useState<string | null>(null);
  const [isPointerActive, setIsPointerActive] = useState(false);
  const pendingPointerRef = useRef<{ noteId: string; x: number; y: number } | null>(null);
  const initialDropIndexRef = useRef<number | null>(null);
  const draggedNoteIdRef = useRef<string | null>(null);
  const dropIndexRef = useRef<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const layoutSnapshotRef = useRef(new Map<string, DOMRect>());
  const settleTimerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || layoutSnapshotRef.current.size === 0) {
      return;
    }

    const movedCards: Array<{ element: HTMLElement; x: number; y: number }> = [];
    grid.querySelectorAll<HTMLElement>("[data-note-id]").forEach((element) => {
      const previousRect = layoutSnapshotRef.current.get(element.dataset.noteId || "");
      if (!previousRect) {
        return;
      }

      const nextRect = element.getBoundingClientRect();
      if (previousRect.left !== nextRect.left || previousRect.top !== nextRect.top) {
        movedCards.push({
          element,
          x: previousRect.left - nextRect.left,
          y: previousRect.top - nextRect.top,
        });
      }
    });
    layoutSnapshotRef.current.clear();

    if (movedCards.length === 0) {
      return;
    }

    movedCards.forEach(({ element, x, y }) => {
      element.style.transition = "none";
      element.style.transform = `translate(${x}px, ${y}px)`;
    });

    const frame = window.requestAnimationFrame(() => {
      movedCards.forEach(({ element }) => {
        element.style.transition = "";
        element.style.transform = "";
      });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [dropIndex]);

  const handlePointerDown = (event: React.PointerEvent<HTMLElement>, noteId: string) => {
    if (!canReorderNotes || event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsPointerActive(true);
    pendingPointerRef.current = { noteId, x: event.clientX, y: event.clientY };
    initialDropIndexRef.current = notes.findIndex((note) => note.id === noteId);
  };

  const resetDragState = () => {
    pendingPointerRef.current = null;
    initialDropIndexRef.current = null;
    draggedNoteIdRef.current = null;
    dropIndexRef.current = null;
    setIsPointerActive(false);
    setDraggedNoteId(null);
    setDropIndex(null);
  };

  const handleDrop = (noteId: string | null, clientX: number, clientY: number) => {
    const grid = gridRef.current;
    const insertionIndex =
      noteId && grid ? getDropIndex(grid, noteId, clientX, clientY) : null;

    if (!noteId || insertionIndex === null) {
      resetDragState();
      return;
    }

    const remainingNotes = notes.filter((note) => note.id !== noteId);
    const boundedInsertionIndex = Math.max(
      0,
      Math.min(insertionIndex, remainingNotes.length)
    );
    const targetNote =
      remainingNotes[boundedInsertionIndex] ||
      remainingNotes[boundedInsertionIndex - 1];

    if (noteId && targetNote && noteId !== targetNote.id) {
      const nextNotes = [...remainingNotes];
      const targetIndex = remainingNotes.findIndex((note) => note.id === targetNote.id);
      const nextIndex =
        boundedInsertionIndex < remainingNotes.length ? targetIndex : targetIndex + 1;
      const movedNote = notes.find((note) => note.id === noteId);
      if (!movedNote) {
        resetDragState();
        return;
      }

      nextNotes.splice(nextIndex, 0, movedNote);
      const hasChangedOrder = nextNotes.some((note, index) => note.id !== notes[index]?.id);

      if (!hasChangedOrder) {
        resetDragState();
        return;
      }

      void onReorderNote({
        noteId,
        targetNoteId: targetNote.id,
        position: boundedInsertionIndex < remainingNotes.length ? "before" : "after",
      });
      setSettlingNoteId(noteId);
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
      settleTimerRef.current = window.setTimeout(() => setSettlingNoteId(null), 360);
    }

    resetDragState();
  };

  const handleReorderKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    noteId: string
  ) => {
    const noteIndex = notes.findIndex((note) => note.id === noteId);
    const movingUp = event.key === "ArrowUp" || event.key === "ArrowLeft";
    const movingDown = event.key === "ArrowDown" || event.key === "ArrowRight";

    if (!movingUp && !movingDown) {
      return;
    }

    const targetIndex = noteIndex + (movingUp ? -1 : 1);
    const targetNote = notes[targetIndex];

    if (!targetNote) {
      return;
    }

    event.preventDefault();
    void onReorderNote({
      noteId,
      targetNoteId: targetNote.id,
      position: movingUp ? "before" : "after",
    });
  };

  const draggedNote = draggedNoteId
    ? notes.find((note) => note.id === draggedNoteId) ?? null
    : null;

  return (
    <div className="min-w-0">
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
              {dropIndex === null
                ? "Move over the board to choose a position"
                : `Drop at position ${dropIndex + 1} of ${notes.length}`}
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
        ref={gridRef}
        className={[
          "grid grid-cols-[repeat(auto-fill,minmax(13.75rem,1fr))] gap-4",
          isPointerActive && "select-none",
        ].filter(Boolean).join(" ")}
        data-testid="notes-grid"
        onPointerMove={(event) => {
          const pendingPointer = pendingPointerRef.current;
          let activeDraggedNoteId = draggedNoteIdRef.current;

          if (!activeDraggedNoteId && pendingPointer) {
            const distance = Math.hypot(
              event.clientX - pendingPointer.x,
              event.clientY - pendingPointer.y
            );

            if (distance < 6) {
              return;
            }

            activeDraggedNoteId = pendingPointer.noteId;
            draggedNoteIdRef.current = activeDraggedNoteId;
            setDraggedNoteId(activeDraggedNoteId);
          }

          const grid = gridRef.current;

          if (!activeDraggedNoteId || !grid) {
            return;
          }

          const nextDropIndex = getDropIndex(
            grid,
            activeDraggedNoteId,
            event.clientX,
            event.clientY
          );

          if (nextDropIndex === dropIndexRef.current) {
            return;
          }

          if (nextDropIndex === null) {
            layoutSnapshotRef.current.clear();
            dropIndexRef.current = null;
            setDropIndex(null);
            return;
          }

          layoutSnapshotRef.current = new Map(
            Array.from(grid.querySelectorAll<HTMLElement>("[data-note-id]"))
              .filter((card) => card.dataset.noteId !== activeDraggedNoteId)
              .map((card) => [card.dataset.noteId || "", card.getBoundingClientRect()])
          );
          dropIndexRef.current = nextDropIndex;
          setDropIndex(nextDropIndex);
        }}
        onPointerUp={(event) => {
          const activeDraggedNoteId = draggedNoteIdRef.current;

          if (activeDraggedNoteId) {
            handleDrop(activeDraggedNoteId, event.clientX, event.clientY);
            return;
          }

          resetDragState();
        }}
        onPointerCancel={resetDragState}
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
              <p className="text-label uppercase tracking-label-lg">{isCreating ? "Creating..." : "Create New Note"}</p>
            </div>
          </Button>
        )}

        {isLoading && <p className="text-xs uppercase tracking-label-lg text-muted-foreground">Loading notes...</p>}

        {!isLoading && notes.map((note, noteIndex) => {
          const preview = (note.content || "No content yet").replace(/\s+/g, " ").trim().slice(0, 160);
          const isIndexed = !note.embeddingPending;
          const isDragged = draggedNoteId === note.id;
          const notesBefore = notes.slice(0, noteIndex);
          const nonDraggedNotesBefore = notesBefore.filter((item) => item.id !== draggedNoteId).length;
          const isDropGap =
            draggedNoteId !== null &&
            note.id !== draggedNoteId &&
            dropIndex !== initialDropIndexRef.current &&
            dropIndex === nonDraggedNotesBefore;

        return (
          <div key={note.id} className="contents">
            {isDropGap && (
              <div
                aria-hidden="true"
                className="flex min-h-45 items-center justify-center rounded-sm border-2 border-dashed border-primary/60 bg-primary/5 text-micro uppercase tracking-label text-primary transition-all duration-200"
              >
                Drop here
              </div>
            )}
            <article
              data-testid="note-card"
              data-note-id={note.id}
              className={[
                "relative aspect-square min-h-45 min-w-0",
                settlingNoteId === note.id && "note-card-settle",
              ].filter(Boolean).join(" ")}
            >
              <Button
                variant="unstyled"
                type="button"
                className={[
                  "flex h-full w-full flex-col overflow-hidden border p-4.25 text-left transition-[transform,opacity,box-shadow,border-color] duration-200 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
                  note.id === selectedId
                    ? "border-subtle bg-card-translucent/40 shadow-card-inset"
                    : "border-overlay/10 bg-card-translucent/40 hover:border-subtle",
                  isDragged && "pointer-events-none border-primary bg-secondary opacity-40 shadow-card-lift",
                ].filter(Boolean).join(" ")}
                onClick={() => onSelectNote(note.id)}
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
                    {semanticResults && note.semanticScore !== null && note.semanticScore !== undefined
                      ? `${(note.semanticScore * 100).toFixed(1)}%`
                      : ""}
                  </span>
                </div>
              </Button>

              {canReorderNotes && (
                <Button
                  variant="unstyled"
                  type="button"
                  data-testid="note-drag-handle"
                  aria-label={`Drag ${note.title || "Untitled"} to reorder`}
                  title={`Drag ${note.title || "Untitled"} to reorder`}
                  aria-describedby="note-reorder-instructions"
                  className={[
                    "absolute right-2 top-2 z-10 grid h-8 w-8 touch-none select-none place-items-center border border-overlay/20 bg-background text-muted-foreground cursor-grab hover:border-primary hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary active:cursor-grabbing",
                    isDragged && "border-primary bg-secondary text-primary shadow-card-lift",
                  ].filter(Boolean).join(" ")}
                  onPointerDown={(event) => handlePointerDown(event, note.id)}
                  onKeyDown={(event) => handleReorderKeyDown(event, note.id)}
                >
                  <GripVertical size={18} aria-hidden="true" />
                </Button>
              )}
            </article>
          </div>
        );
      })}

        {draggedNoteId &&
          dropIndex !== initialDropIndexRef.current &&
          dropIndex === notes.filter((note) => note.id !== draggedNoteId).length && (
            <div
              aria-hidden="true"
              className="flex min-h-45 items-center justify-center rounded-sm border-2 border-dashed border-primary/60 bg-primary/5 text-micro uppercase tracking-label text-primary transition-all duration-200"
            >
              Drop here
            </div>
          )}
      </div>
    </div>
  );
}
