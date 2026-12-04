"use client";

import { useEffect, useState } from "react";
import { updateNote } from "@/lib/notes-api";
import type { Note, ToastKind } from "@/types/workspace";

type UseNoteAutosaveOptions = {
  activeBoardId: string;
  activeShareToken: string | null;
  canEditBoard: boolean;
  selectedId: string;
  selectedNote: Note | null;
  draftTitle: string;
  draftContent: string;
  onNoteUpdated: (note: Note) => void;
  onStatusChange: (status: string) => void;
  pushToast: (kind: ToastKind, message: string) => void;
};

export function useNoteAutosave({
  activeBoardId,
  activeShareToken,
  canEditBoard,
  selectedId,
  selectedNote,
  draftTitle,
  draftContent,
  onNoteUpdated,
  onStatusChange,
  pushToast,
}: UseNoteAutosaveOptions) {
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState("");

  useEffect(() => {
    if (!selectedId || !selectedNote || !canEditBoard) {
      return;
    }

    if (draftTitle === selectedNote.title && draftContent === selectedNote.content) {
      return;
    }

    const timer = window.setTimeout(async () => {
      setIsSaving(true);
      onStatusChange("Autosaving...");

      try {
        const updatedNote = await updateNote({
          boardId: activeBoardId,
          shareToken: activeShareToken,
          noteId: selectedId,
          title: draftTitle,
          content: draftContent,
        });

        onNoteUpdated(updatedNote);
        setLastSavedAt(new Date().toLocaleTimeString());
        onStatusChange("Autosave complete");
      } catch (error) {
        onStatusChange(error instanceof Error ? error.message : "Autosave failed");
        pushToast("error", "Autosave failed");
      } finally {
        setIsSaving(false);
      }
    }, 2500);

    return () => window.clearTimeout(timer);
  }, [
    activeBoardId,
    activeShareToken,
    canEditBoard,
    draftContent,
    draftTitle,
    onNoteUpdated,
    onStatusChange,
    pushToast,
    selectedId,
    selectedNote,
  ]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        onStatusChange("Manual save shortcut captured. Autosave remains active.");
        pushToast("info", "Autosave is active. Changes sync automatically.");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onStatusChange, pushToast]);

  return { isSaving, lastSavedAt };
}
