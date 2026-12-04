"use client";

import { useCallback, useMemo, useState, type KeyboardEvent } from "react";
import {
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";
import type { Note, NoteReorder } from "@/types/workspace";

type UseNoteReorderingOptions = {
  notes: Note[];
  onReorderNote: (reorder: NoteReorder) => void;
};

type DragOverlaySize = {
  width: number;
  height: number;
};

export function useNoteReordering({
  notes,
  onReorderNote,
}: UseNoteReorderingOptions) {
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [activeCardSize, setActiveCardSize] = useState<DragOverlaySize | null>(null);
  const [overNoteId, setOverNoteId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  );

  const activeNote = useMemo(
    () => notes.find((note) => note.id === activeNoteId) ?? null,
    [activeNoteId, notes]
  );
  const activeIndex = notes.findIndex((note) => note.id === activeNoteId);

  const clearDragState = useCallback(() => {
    setActiveNoteId(null);
    setActiveCardSize(null);
    setOverNoteId(null);
  }, []);

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setActiveNoteId(String(event.active.id));
    setOverNoteId(String(event.active.id));

    const initialRect = event.active.rect.current.initial;
    setActiveCardSize(
      initialRect
        ? { width: initialRect.width, height: initialRect.height }
        : null
    );
  }, []);

  const handleDragOver = useCallback((event: DragOverEvent) => {
    setOverNoteId(event.over ? String(event.over.id) : null);
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const activeId = String(event.active.id);
      const targetId = event.over ? String(event.over.id) : null;
      const sourceIndex = notes.findIndex((note) => note.id === activeId);
      const targetIndex = targetId
        ? notes.findIndex((note) => note.id === targetId)
        : -1;

      if (
        targetId &&
        targetId !== activeId &&
        sourceIndex >= 0 &&
        targetIndex >= 0 &&
        sourceIndex !== targetIndex
      ) {
        const reorderedNotes = arrayMove(notes, sourceIndex, targetIndex);
        const movedNote = reorderedNotes[targetIndex];
        const neighborNote = reorderedNotes[targetIndex + (sourceIndex < targetIndex ? -1 : 1)];

        if (movedNote && neighborNote) {
          onReorderNote({
            noteId: movedNote.id,
            targetNoteId: neighborNote.id,
            position: sourceIndex < targetIndex ? "after" : "before",
          });
        }
      }

      clearDragState();
    },
    [clearDragState, notes, onReorderNote]
  );

  const handleDragCancel = useCallback(() => {
    clearDragState();
  }, [clearDragState]);

  const getDropPosition = useCallback(
    (noteId: string): "before" | "after" => {
      const targetIndex = notes.findIndex((note) => note.id === noteId);
      return activeIndex < targetIndex ? "after" : "before";
    },
    [activeIndex, notes]
  );

  const handleReorderKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, noteId: string) => {
      const noteIndex = notes.findIndex((note) => note.id === noteId);
      const movingUp = event.key === "ArrowUp" || event.key === "ArrowLeft";
      const movingDown = event.key === "ArrowDown" || event.key === "ArrowRight";
      const targetNote = notes[noteIndex + (movingUp ? -1 : 1)];

      if ((!movingUp && !movingDown) || !targetNote) {
        return;
      }

      event.preventDefault();
      onReorderNote({
        noteId,
        targetNoteId: targetNote.id,
        position: movingUp ? "before" : "after",
      });
    },
    [notes, onReorderNote]
  );

  return {
    sensors,
    activeNote,
    activeNoteId,
    activeCardSize,
    overNoteId,
    handleDragStart,
    handleDragOver,
    handleDragEnd,
    handleDragCancel,
    handleReorderKeyDown,
    getDropPosition,
  };
}
