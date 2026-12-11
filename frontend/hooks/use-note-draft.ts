"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { listBoardNotes } from "@/lib/notes-api";
import type { NoteDraft, NoteSaveConflict } from "@/hooks/use-note-autosave";
import type { Note, ToastKind } from "@/types/workspace";

const DEFAULT_DRAFT: NoteDraft = {
  noteId: "",
  title: "Quick note",
  content: "Start writing your Synapse note...",
};

/** Holds the editor draft and its last known server snapshot. */
export function useNoteDraftState() {
  const [draft, setDraft] = useState<NoteDraft>(DEFAULT_DRAFT);
  const draftRef = useRef(draft);
  const serverSnapshotRef = useRef<NoteDraft | null>(null);
  draftRef.current = draft;

  const setDraftTitle = useCallback(
    (title: string) => setDraft((previous) => ({ ...previous, title })),
    []
  );
  const setDraftContent = useCallback(
    (content: string) => setDraft((previous) => ({ ...previous, content })),
    []
  );
  const resetDraft = useCallback(() => setDraft(DEFAULT_DRAFT), []);

  return {
    draft,
    draftTitle: draft.title,
    draftContent: draft.content,
    draftRef,
    serverSnapshotRef,
    setDraft,
    setDraftTitle,
    setDraftContent,
    resetDraft,
  };
}

export type NoteDraftState = ReturnType<typeof useNoteDraftState>;

type UseNoteDraftSyncOptions = {
  activeBoardId: string;
  activeShareToken: string | null;
  notes: Note[];
  selectedId: string;
  selectedNote: Note | null;
  draftState: NoteDraftState;
  autosave: { conflict: NoteSaveConflict | null; dismissConflict: () => void };
  setNotes: Dispatch<SetStateAction<Note[]>>;
  setSelectedId: Dispatch<SetStateAction<string>>;
  onStatusChange: (status: string) => void;
  pushToast: (kind: ToastKind, message: string) => void;
};

/**
 * Adopts server versions into the draft while keeping unsaved local edits, and resolves save conflicts.
 * Must be called after useNoteAutosave so its flush-on-switch effect still sees the previous draft.
 */
export function useNoteDraftSync({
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
}: UseNoteDraftSyncOptions) {
  const { draftRef, serverSnapshotRef, setDraft } = draftState;
  const { conflict, dismissConflict } = autosave;

  useEffect(() => {
    if (!activeBoardId) {
      return;
    }

    setSelectedId("");
    setDraft(DEFAULT_DRAFT);
    serverSnapshotRef.current = null;
  }, [activeBoardId, activeShareToken, serverSnapshotRef, setDraft, setSelectedId]);

  useEffect(() => {
    if (!selectedNote) {
      return;
    }

    const previousServer = serverSnapshotRef.current;
    const currentDraft = draftRef.current;
    const hasLocalEdits =
      previousServer?.noteId === selectedNote.id &&
      (currentDraft.title !== previousServer.title || currentDraft.content !== previousServer.content);

    serverSnapshotRef.current = {
      noteId: selectedNote.id,
      title: selectedNote.title,
      content: selectedNote.content,
    };

    // Unsaved local text is kept; the autosave version check decides how it reaches the server.
    if (currentDraft.noteId === selectedNote.id && hasLocalEdits) {
      return;
    }

    setDraft({ noteId: selectedNote.id, title: selectedNote.title, content: selectedNote.content });
  }, [draftRef, selectedNote, serverSnapshotRef, setDraft]);

  useEffect(() => {
    if (!selectedId || selectedNote) {
      return;
    }

    const nextSelectedNote = notes[0];
    setSelectedId(nextSelectedNote?.id || "");

    if (!nextSelectedNote) {
      setDraft({ noteId: "", title: "", content: "" });
    }
  }, [notes, selectedId, selectedNote, setDraft, setSelectedId]);

  // Keeps the latest server version and drops the local conflicting text, after the user chooses so.
  const useLatestVersionAfterConflict = useCallback(async () => {
    const conflictNoteId = conflict?.noteId;

    if (!conflictNoteId || !activeBoardId) {
      return;
    }

    try {
      const latestNotes = await listBoardNotes({ boardId: activeBoardId, shareToken: activeShareToken });
      const latestNote = latestNotes.find((note) => note.id === conflictNoteId);

      setNotes(latestNotes);
      dismissConflict();

      if (latestNote) {
        setDraft({ noteId: latestNote.id, title: latestNote.title, content: latestNote.content });
        onStatusChange("Loaded the latest version");
      } else {
        setSelectedId("");
        onStatusChange("This note was deleted");
      }
    } catch {
      pushToast("error", "Unable to load the latest version");
    }
  }, [
    activeBoardId,
    activeShareToken,
    conflict,
    dismissConflict,
    onStatusChange,
    pushToast,
    setDraft,
    setNotes,
    setSelectedId,
  ]);

  return { useLatestVersionAfterConflict };
}
