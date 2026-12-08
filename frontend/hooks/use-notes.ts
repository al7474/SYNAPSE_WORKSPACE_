"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
import { useNoteSearch } from "@/hooks/use-note-search";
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
  const [draftTitle, setDraftTitle] = useState("Quick note");
  const [draftContent, setDraftContent] = useState("Start writing your Synapse note...");
  const [notesFilter, setNotesFilter] = useState<NotesFilter>("all");
  const [isDeleting, setIsDeleting] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isReordering, setIsReordering] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const search = useNoteSearch({
    activeBoardId,
    activeShareToken,
    onStatusChange,
  });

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

  const visibleNotes = useMemo(
    () => search.semanticResults || filteredNotes,
    [filteredNotes, search.semanticResults]
  );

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
      search.clearSemanticResults();
      setSelectedId((previousSelectedId) => previousSelectedId || boardNotes[0]?.id || "");
      onStatusChange("Workspace synced");
    } catch (error) {
      onStatusChange(error instanceof Error ? error.message : "Failed to load notes");
    } finally {
      setIsLoading(false);
    }
  }, [activeBoardId, activeShareToken, onStatusChange, search.clearSemanticResults, sessionId]);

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
      search.removeSemanticResult(deletedNoteId);
      setSelectedId((previousSelectedId) =>
        previousSelectedId === deletedNoteId ? "" : previousSelectedId
      );
    },
    [search.removeSemanticResult]
  );

  const handleRealtimeError = useCallback(() => {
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
    selectedNote,
    draftTitle,
    draftContent,
    onNoteUpdated: handleRealtimeNoteUpdated,
    onStatusChange,
    pushToast,
  });

  useEffect(() => {
    if (!activeBoardId) {
      return;
    }

    setSelectedId("");
    setDraftTitle("Quick note");
    setDraftContent("Start writing your Synapse note...");
  }, [activeBoardId, activeShareToken]);

  useEffect(() => {
    if (!selectedNote) {
      return;
    }

    setDraftTitle(selectedNote.title);
    setDraftContent(selectedNote.content);
  }, [selectedNote]);

  useEffect(() => {
    if (!selectedId || selectedNote) {
      return;
    }

    const nextSelectedNote = notes[0];
    setSelectedId(nextSelectedNote?.id || "");

    if (!nextSelectedNote) {
      setDraftTitle("");
      setDraftContent("");
    }
  }, [notes, selectedId, selectedNote]);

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
      setDraftTitle(createdNote.title);
      setDraftContent(createdNote.content);
      await loadNotes();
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
    loadNotes,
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
        setDraftTitle(importedNote.title);
        setDraftContent(importedNote.content);
        await loadNotes();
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
      loadNotes,
      onStatusChange,
      pushToast,
    ]
  );

  const handleDeleteSelected = useCallback(async () => {
    if (!selectedId || !activeBoardId || !canEditBoard) {
      return;
    }

    setIsDeleting(true);
    onStatusChange("Deleting note...");

    try {
      const deleted = await deleteBoardNote({
        boardId: activeBoardId,
        shareToken: activeShareToken,
        noteId: selectedId,
      });

      if (!deleted) {
        throw new Error("Unable to delete note");
      }

      const nextNotes = notes.filter((note) => note.id !== selectedId);
      setNotes(nextNotes);
      search.clearSemanticResults();

      if (nextNotes.length > 0) {
        setSelectedId(nextNotes[0].id);
      } else {
        setSelectedId("");
        setDraftTitle("");
        setDraftContent("");
      }

      onStatusChange("Note deleted");
      pushToast("success", "Note deleted");
    } catch (error) {
      onStatusChange(error instanceof Error ? error.message : "Delete failed");
      pushToast("error", "Delete failed");
    } finally {
      setIsDeleting(false);
      setShowDeleteConfirm(false);
    }
  }, [
    activeBoardId,
    activeShareToken,
    canEditBoard,
    notes,
    onStatusChange,
    pushToast,
    search.clearSemanticResults,
    selectedId,
    sessionId,
  ]);

  const resetNotes = useCallback(() => {
    setNotes([]);
    setSelectedId("");
    setDraftTitle("Quick note");
    setDraftContent("Start writing your Synapse note...");
    search.clearSemanticResults();
    setShowDeleteConfirm(false);
  }, [search.clearSemanticResults]);

  return {
    notes,
    visibleNotes,
    selectedId,
    selectedNote,
    draftTitle,
    draftContent,
    searchText: search.searchText,
    minSimilarity: search.minSimilarity,
    notesFilter,
    semanticResults: search.semanticResults,
    isManualSearching: search.isManualSearching,
    isDeleting,
    isLoading,
    isCreating,
    isReordering,
    canReorderNotes:
      canEditBoard &&
      !isReordering &&
      notesFilter === "all" &&
      search.semanticResults === null &&
      search.searchText.trim().length === 0,
    isSaving: autosave.isSaving,
    showDeleteConfirm,
    lastSavedAt: autosave.lastSavedAt,
    setSelectedId,
    setDraftTitle,
    setDraftContent,
    setSearchText: search.setSearchText,
    setMinSimilarity: search.setMinSimilarity,
    setNotesFilter,
    setShowDeleteConfirm,
    loadNotes,
    runSemanticSearch: search.runSemanticSearch,
    handleCreateNote,
    handleImportNote,
    isImporting,
    handleDeleteSelected,
    handleReorderNote,
    resetNotes,
  };
}
