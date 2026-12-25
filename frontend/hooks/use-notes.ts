"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createBoardNote,
  deleteBoardNote,
  importBoardNoteFromSource,
  listBoardNotes,
  reorderBoardNotes,
  type NoteImportResult,
  type NoteImportSource,
} from "@/lib/notes-api";
import { useNoteAutosave } from "@/hooks/use-note-autosave";
import { useNoteDraftState, useNoteDraftSync } from "@/hooks/use-note-draft";
import { useNoteSubscriptions } from "@/hooks/use-note-subscriptions";
import type { Note, NoteReorder, NotesFilter, ToastKind } from "@/types/workspace";

type UseNotesOptions = {
  sessionId: string;
  activeBoardId: string;
  activeShareToken: string | null;
  canEditBoard: boolean;
  onStatusChange: (status: string) => void;
  pushToast: (kind: ToastKind, message: string) => void;
};

export function useNotes({
  sessionId,
  activeBoardId,
  activeShareToken,
  canEditBoard,
  onStatusChange,
  pushToast,
}: UseNotesOptions) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [titleFocusNoteId, setTitleFocusNoteId] = useState<string | null>(null);
  const realtimeErrorShownRef = useRef(false);
  const draftState = useNoteDraftState();
  const {
    draft,
    draftTitle,
    draftContent,
    setDraft,
    setDraftTitle,
    setDraftContent,
    resetDraft,
  } = draftState;
  const [notesFilter, setNotesFilter] = useState<NotesFilter>("all");
  const [isDeleting, setIsDeleting] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isReordering, setIsReordering] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [pendingDeleteNoteId, setPendingDeleteNoteId] = useState<string | null>(null);
  const [loadedBoardId, setLoadedBoardId] = useState<string | null>(null);
  const pendingDeleteNote = useMemo(
    () => notes.find((note) => note.id === pendingDeleteNoteId) ?? null,
    [notes, pendingDeleteNoteId]
  );

  const selectedNote = useMemo(
    () => notes.find((note) => note.id === selectedId) || null,
    [notes, selectedId]
  );

  const filteredNotes = useMemo(() => {
    if (notesFilter === "indexed") {
      return notes.filter((note) => !note.embeddingPending);
    }

    if (notesFilter === "pending") {
      return notes.filter((note) => note.embeddingPending);
    }

    return notes;
  }, [notes, notesFilter]);

  const loadNotes = useCallback(async () => {
    if (!sessionId || !activeBoardId) {
      return;
    }

    setIsLoading(true);
    onStatusChange("Loading notes...");

    try {
      const boardNotes = await listBoardNotes({
        boardId: activeBoardId,
        shareToken: activeShareToken,
      });

      setNotes(boardNotes);
      setLoadedBoardId(activeBoardId);
      setSelectedId((previousSelectedId) => previousSelectedId || boardNotes[0]?.id || "");
      onStatusChange("Workspace synced");
    } catch (error) {
      onStatusChange(error instanceof Error ? error.message : "Failed to load notes");
    } finally {
      setIsLoading(false);
    }
  }, [activeBoardId, activeShareToken, onStatusChange, sessionId]);

  const handleReorderNote = useCallback(
    async ({ noteId, targetNoteId, position }: NoteReorder) => {
      if (!canEditBoard || isReordering || noteId === targetNoteId) {
        return;
      }

      const sourceIndex = notes.findIndex((note) => note.id === noteId);
      const targetIndex = notes.findIndex((note) => note.id === targetNoteId);

      if (sourceIndex === -1 || targetIndex === -1) {
        return;
      }

      const nextNotes = [...notes];
      const [movedNote] = nextNotes.splice(sourceIndex, 1);
      const insertionIndex =
        position === "after"
          ? sourceIndex < targetIndex
            ? targetIndex
            : targetIndex + 1
          : sourceIndex < targetIndex
            ? targetIndex - 1
            : targetIndex;
      nextNotes.splice(insertionIndex, 0, movedNote);

      if (nextNotes.every((note, index) => note.id === notes[index]?.id)) {
        return;
      }

      setNotes(nextNotes);
      setIsReordering(true);
      onStatusChange("Saving note order...");

      try {
        const reorderedNotes = await reorderBoardNotes({
          boardId: activeBoardId,
          shareToken: activeShareToken,
          noteIds: nextNotes.map((note) => note.id),
        });

        setNotes(reorderedNotes);
        onStatusChange("Note order saved");
      } catch (error) {
        await loadNotes();
        const message = error instanceof Error ? error.message : "Unable to save note order";
        onStatusChange(message);
        pushToast("error", "Unable to save note order");
      } finally {
        setIsReordering(false);
      }
    },
    [
      activeBoardId,
      activeShareToken,
      canEditBoard,
      isReordering,
      loadNotes,
      notes,
      onStatusChange,
      pushToast,
    ]
  );

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  const handleRealtimeNoteUpdated = useCallback((note: Note) => {
    realtimeErrorShownRef.current = false;
    setNotes((previousNotes) => {
      const existingIndex = previousNotes.findIndex((item) => item.id === note.id);
      const nextNotes =
        existingIndex === -1
          ? [...previousNotes, note]
          : previousNotes.map((item) => (item.id === note.id ? note : item));

      return nextNotes.sort((left, right) => left.sortOrder - right.sortOrder);
    });
  }, []);

  const handleRealtimeNoteDeleted = useCallback(
    (deletedNoteId: string) => {
      setNotes((previousNotes) => previousNotes.filter((note) => note.id !== deletedNoteId));
      setSelectedId((previousSelectedId) =>
        previousSelectedId === deletedNoteId ? "" : previousSelectedId
      );
    },
    []
  );

  const handleRealtimeError = useCallback(() => {
    // EventSource reconnects on its own, so report one interruption per disconnect instead of one per retry.
    if (realtimeErrorShownRef.current) {
      return;
    }

    realtimeErrorShownRef.current = true;
    pushToast("error", "Realtime connection interrupted");
  }, [pushToast]);

  useNoteSubscriptions({
    sessionId,
    activeBoardId,
    activeShareToken,
    onNoteUpdated: handleRealtimeNoteUpdated,
    onNoteDeleted: handleRealtimeNoteDeleted,
    onError: handleRealtimeError,
  });

  const autosave = useNoteAutosave({
    activeBoardId,
    activeShareToken,
    canEditBoard,
    selectedId,
    notes,
    draft,
    onNoteUpdated: handleRealtimeNoteUpdated,
    onStatusChange,
    pushToast,
  });

  const { useLatestVersionAfterConflict } = useNoteDraftSync({
    activeBoardId,
    activeShareToken,
    notes,
    selectedId,
    selectedNote,
    draftState,
    autosave,
    setNotes,
    setSelectedId,
    onStatusChange,
    pushToast,
  });

  const handleCreateNote = useCallback(async (): Promise<boolean> => {
    if (!activeBoardId || !canEditBoard) {
      return false;
    }

    setIsCreating(true);
    onStatusChange("Creating note...");

    try {
      const createdNote = await createBoardNote({
        boardId: activeBoardId,
        shareToken: activeShareToken,
        title: "Untitled Note",
        content: "",
      });
      setNotes((previousNotes) => [
        createdNote,
        ...previousNotes.filter((note) => note.id !== createdNote.id),
      ]);
      setSelectedId(createdNote.id);
      setDraft({ noteId: createdNote.id, title: createdNote.title, content: createdNote.content });
      setTitleFocusNoteId(createdNote.id);
      onStatusChange("Note created");
      pushToast("success", "Note created");
      return true;
    } catch (error) {
      onStatusChange(error instanceof Error ? error.message : "Create failed");
      pushToast("error", "Unable to create note");
      return false;
    } finally {
      setIsCreating(false);
    }
  }, [
    activeBoardId,
    activeShareToken,
    canEditBoard,
    onStatusChange,
    pushToast,
    sessionId,
  ]);

  const handleImportNote = useCallback(
    async (source: NoteImportSource): Promise<NoteImportResult | null> => {
      if (!activeBoardId || !canEditBoard) {
        return null;
      }

      setIsImporting(true);
      onStatusChange("Analyzing document...");

      try {
        const result = await importBoardNoteFromSource({
          boardId: activeBoardId,
          shareToken: activeShareToken,
          source,
        });
        const importedNote = result.note;
        setNotes((previousNotes) => [
          importedNote,
          ...previousNotes.filter((note) => note.id !== importedNote.id),
        ]);
        setSelectedId(importedNote.id);
        setDraft({ noteId: importedNote.id, title: importedNote.title, content: importedNote.content });
        onStatusChange("Note imported");

        if (result.status === "ANALYZED") {
          pushToast("success", "Note created from document");
        } else {
          pushToast("info", "AI analysis is unavailable; the original text was saved");
        }

        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to import document";
        onStatusChange(message);
        pushToast("error", message);
        return null;
      } finally {
        setIsImporting(false);
      }
    },
    [
      activeBoardId,
      activeShareToken,
      canEditBoard,
      onStatusChange,
      pushToast,
    ]
  );

  const requestDeleteNote = useCallback(
    (noteId: string) => {
      if (!canEditBoard || !notes.some((note) => note.id === noteId)) {
        return;
      }

      setPendingDeleteNoteId(noteId);
      setShowDeleteConfirm(true);
    },
    [canEditBoard, notes]
  );

  const cancelDeleteNote = useCallback(() => {
    if (isDeleting) {
      return;
    }

    setShowDeleteConfirm(false);
    setPendingDeleteNoteId(null);
  }, [isDeleting]);

  const handleConfirmDeleteNote = useCallback(async () => {
    const noteId = pendingDeleteNoteId;

    if (!noteId || !activeBoardId || !canEditBoard) {
      return;
    }

    setIsDeleting(true);
    autosave.discardPendingSave(noteId);
    onStatusChange("Deleting note...");

    try {
      const deleted = await deleteBoardNote({
        boardId: activeBoardId,
        shareToken: activeShareToken,
        noteId,
      });

      if (!deleted) {
        throw new Error("Unable to delete note");
      }

      const nextNotes = notes.filter((note) => note.id !== noteId);
      setNotes(nextNotes);

      if (selectedId === noteId) {
        if (nextNotes.length > 0) {
          setSelectedId(nextNotes[0].id);
        } else {
          setSelectedId("");
          setDraft({ noteId: "", title: "", content: "" });
        }
      }

      onStatusChange("Note deleted");
      pushToast("success", "Note deleted");
      setShowDeleteConfirm(false);
      setPendingDeleteNoteId(null);
    } catch (error) {
      onStatusChange(error instanceof Error ? error.message : "Delete failed");
      pushToast("error", "Delete failed");
    } finally {
      setIsDeleting(false);
    }
  }, [
    activeBoardId,
    activeShareToken,
    autosave.discardPendingSave,
    canEditBoard,
    notes,
    onStatusChange,
    pendingDeleteNoteId,
    pushToast,
    selectedId,
  ]);

  const resetNotes = useCallback(() => {
    setNotes([]);
    setLoadedBoardId(null);
    setSelectedId("");
    resetDraft();
    setShowDeleteConfirm(false);
    setPendingDeleteNoteId(null);
  }, [resetDraft]);

  return {
    notes,
    loadedBoardId,
    visibleNotes: filteredNotes,
    selectedId,
    selectedNote,
    draftTitle,
    draftContent,
    notesFilter,
    isDeleting,
    isLoading,
    isCreating,
    isReordering,
    canReorderNotes: canEditBoard && !isReordering && notesFilter === "all",
    saveState: autosave.saveState,
    saveConflict: autosave.conflict,
    titleFocusNoteId,
    showDeleteConfirm,
    pendingDeleteNote,
    lastSavedAt: autosave.lastSavedAt,
    setSelectedId,
    setDraftTitle,
    setDraftContent,
    setNotesFilter,
    requestDeleteNote,
    cancelDeleteNote,
    loadNotes,
    handleCreateNote,
    handleImportNote,
    isImporting,
    handleConfirmDeleteNote,
    handleReorderNote,
    resetNotes,
    retrySave: autosave.retrySave,
    keepLocalVersion: autosave.keepLocalVersion,
    useLatestVersionAfterConflict,
  };
}
