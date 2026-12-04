"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import type { Note, NoteReorder } from "@/types/workspace";

type PositionedCard = {
  index: number;
  bounds: DOMRect;
};

type NoteRow = {
  top: number;
  bottom: number;
  cards: PositionedCard[];
};

type UseNoteReorderingOptions = {
  notes: Note[];
  canReorderNotes: boolean;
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
  const rows: NoteRow[] = [];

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

export function useNoteReordering({
  notes,
  canReorderNotes,
  onReorderNote,
}: UseNoteReorderingOptions) {
  const [draggedNoteId, setDraggedNoteId] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [settlingNoteId, setSettlingNoteId] = useState<string | null>(null);
  const [isPointerActive, setIsPointerActive] = useState(false);
  const pendingPointerRef = useRef<{ noteId: string; x: number; y: number } | null>(null);
  const draggedNoteIdRef = useRef<string | null>(null);
  const dropIndexRef = useRef<number | null>(null);
  const initialDropIndexRef = useRef<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const layoutSnapshotRef = useRef(new Map<string, DOMRect>());
  const pendingLayoutAnimationRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (!pendingLayoutAnimationRef.current) {
      return;
    }

    pendingLayoutAnimationRef.current = false;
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
  }, [notes]);

  useEffect(
    () => () => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
    },
    []
  );

  const resetDragState = useCallback(() => {
    pendingPointerRef.current = null;
    draggedNoteIdRef.current = null;
    dropIndexRef.current = null;
    initialDropIndexRef.current = null;
    setIsPointerActive(false);
    setDraggedNoteId(null);
    setDropIndex(null);
  }, []);

  const handlePointerDown = useCallback(
    (event: PointerEvent<HTMLElement>, noteId: string) => {
      if (!canReorderNotes || event.button !== 0) {
        return;
      }

      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setIsPointerActive(true);
      pendingPointerRef.current = { noteId, x: event.clientX, y: event.clientY };
      initialDropIndexRef.current = notes.findIndex((note) => note.id === noteId);
    },
    [canReorderNotes, notes]
  );

  const handleDrop = useCallback(
    (noteId: string, clientX: number, clientY: number) => {
      const grid = gridRef.current;
      const insertionIndex =
        grid ? getDropIndex(grid, noteId, clientX, clientY) : null;

      if (insertionIndex === null) {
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

      if (targetNote && noteId !== targetNote.id) {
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

        const gridElement = gridRef.current;
        if (gridElement) {
          layoutSnapshotRef.current = new Map(
            Array.from(gridElement.querySelectorAll<HTMLElement>("[data-note-id]")).map(
              (card) => [card.dataset.noteId || "", card.getBoundingClientRect()]
            )
          );
          pendingLayoutAnimationRef.current = true;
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
        settleTimerRef.current = window.setTimeout(() => setSettlingNoteId(null), 260);
      }

      resetDragState();
    },
    [notes, onReorderNote, resetDragState]
  );

  const handlePointerMove = useCallback((event: PointerEvent<HTMLDivElement>) => {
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

    dropIndexRef.current = nextDropIndex;
    setDropIndex(nextDropIndex);
  }, []);

  const handlePointerUp = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const activeDraggedNoteId = draggedNoteIdRef.current;

      if (activeDraggedNoteId) {
        handleDrop(activeDraggedNoteId, event.clientX, event.clientY);
        return;
      }

      resetDragState();
    },
    [handleDrop, resetDragState]
  );

  const handleReorderKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, noteId: string) => {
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
    },
    [notes, onReorderNote]
  );

  return {
    draggedNoteId,
    dropIndex,
    settlingNoteId,
    isPointerActive,
    gridRef,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleReorderKeyDown,
    resetDragState,
  };
}
