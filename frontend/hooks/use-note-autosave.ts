"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { GraphQLRequestError } from "@/lib/graphql-client";
import { updateNote } from "@/lib/notes-api";
import type { Note, NoteSaveState, ToastKind } from "@/types/workspace";

const AUTOSAVE_DELAY_MS = 2500;
const RETRY_DELAY_MS = 5000;

/** The editor text, tagged with the note it belongs to so it can never be saved to another note. */
export type NoteDraft = {
  noteId: string;
  title: string;
  content: string;
};

export type NoteSaveConflict = {
  noteId: string;
};

type PendingSave = NoteDraft & {
  boardId: string;
  shareToken: string | null;
  forceOverwrite: boolean;
};

type UseNoteAutosaveOptions = {
  activeBoardId: string;
  activeShareToken: string | null;
  canEditBoard: boolean;
  selectedId: string;
  notes: Note[];
  draft: NoteDraft;
  onNoteUpdated: (note: Note) => void;
  onStatusChange: (status: string) => void;
  pushToast: (kind: ToastKind, message: string) => void;
};

function isNetworkFailure(error: unknown): boolean {
  return error instanceof TypeError || (typeof navigator !== "undefined" && !navigator.onLine);
}

export function useNoteAutosave({
  activeBoardId,
  activeShareToken,
  canEditBoard,
  selectedId,
  notes,
  draft,
  onNoteUpdated,
  onStatusChange,
  pushToast,
}: UseNoteAutosaveOptions) {
  const [saveState, setSaveState] = useState<NoteSaveState>("idle");
  const [lastSavedAt, setLastSavedAt] = useState("");
  const [conflict, setConflict] = useState<NoteSaveConflict | null>(null);
  const notesRef = useRef(notes);
  const pendingRef = useRef<PendingSave | null>(null);
  const timerRef = useRef<number | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const inFlightRef = useRef(0);
  const flushRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const callbacksRef = useRef({ onNoteUpdated, onStatusChange, pushToast });

  notesRef.current = notes;
  callbacksRef.current = { onNoteUpdated, onStatusChange, pushToast };

  const clearRetryTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Saves run one at a time, so a slow earlier request can never land after a newer one.
  const runSave = useCallback(async (save: PendingSave): Promise<void> => {
    const callbacks = callbacksRef.current;
    const knownNote = notesRef.current.find((note) => note.id === save.noteId);

    inFlightRef.current += 1;
    setSaveState("saving");
    callbacks.onStatusChange("Saving note...");

    try {
      const updatedNote = await updateNote({
        boardId: save.boardId,
        shareToken: save.shareToken,
        noteId: save.noteId,
        title: save.title,
        content: save.content,
        expectedUpdatedAt: save.forceOverwrite ? null : (knownNote?.updatedAt ?? null),
      });

      // Updated synchronously so the next queued save sends the version this save produced.
      notesRef.current = notesRef.current.map((note) => (note.id === updatedNote.id ? updatedNote : note));
      callbacks.onNoteUpdated(updatedNote);
      setLastSavedAt(new Date().toLocaleTimeString());
      setSaveState(pendingRef.current ? "unsaved" : "saved");
      callbacks.onStatusChange(pendingRef.current ? "Unsaved changes" : "All changes saved");
    } catch (error) {
      if (error instanceof GraphQLRequestError && error.code === "NOTE_CONFLICT") {
        setConflict({ noteId: save.noteId });
        setSaveState("conflict");
        callbacks.onStatusChange("This note was changed elsewhere");
        return;
      }

      pendingRef.current = pendingRef.current ?? save;

      if (isNetworkFailure(error)) {
        setSaveState("offline");
        callbacks.onStatusChange("Offline. Changes will be saved when the connection returns.");
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          void flushRef.current();
        }, RETRY_DELAY_MS);
        return;
      }

      setSaveState("error");
      callbacks.onStatusChange(error instanceof Error ? error.message : "Autosave failed");
      callbacks.pushToast("error", "Autosave failed");
    } finally {
      inFlightRef.current -= 1;
    }
  }, []);

  const flush = useCallback((): Promise<void> => {
    clearRetryTimer();
    const save = pendingRef.current;

    if (!save) {
      return queueRef.current;
    }

    pendingRef.current = null;
    queueRef.current = queueRef.current.then(() => runSave(save));
    return queueRef.current;
  }, [clearRetryTimer, runSave]);

  const scheduleFlush = useCallback(
    (delayMs: number) => {
      clearRetryTimer();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void flush();
      }, delayMs);
    },
    [clearRetryTimer, flush]
  );

  flushRef.current = flush;

  // Compares the draft with the last known server version of its own note.
  useEffect(() => {
    if (!canEditBoard || !activeBoardId || !draft.noteId || conflict?.noteId === draft.noteId) {
      return;
    }

    const serverNote = notes.find((note) => note.id === draft.noteId);

    if (!serverNote) {
      return;
    }

    if (draft.title === serverNote.title && draft.content === serverNote.content) {
      if (pendingRef.current?.noteId === draft.noteId) {
        pendingRef.current = null;
        clearRetryTimer();
      }
      return;
    }

    pendingRef.current = {
      boardId: activeBoardId,
      shareToken: activeShareToken,
      noteId: draft.noteId,
      title: draft.title,
      content: draft.content,
      forceOverwrite: false,
    };
    setSaveState((current) => (current === "saving" ? current : "unsaved"));
    scheduleFlush(AUTOSAVE_DELAY_MS);
  }, [activeBoardId, activeShareToken, canEditBoard, clearRetryTimer, conflict, draft, notes, scheduleFlush]);

  // Changing notes must not lose the previous note's pending text.
  useEffect(() => {
    const pending = pendingRef.current;

    if (pending && pending.noteId !== selectedId) {
      void flush();
    }
  }, [flush, selectedId]);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (pendingRef.current || inFlightRef.current > 0) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const handleOnline = () => {
      void flush();
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("online", handleOnline);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("online", handleOnline);
      void flush();
    };
  }, [flush]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();

        if (pendingRef.current) {
          void flush();
        } else {
          callbacksRef.current.onStatusChange("All changes saved");
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [flush]);

  const keepLocalVersion = useCallback(() => {
    if (!conflict || conflict.noteId !== draft.noteId) {
      return;
    }

    setConflict(null);
    pendingRef.current = {
      boardId: activeBoardId,
      shareToken: activeShareToken,
      noteId: draft.noteId,
      title: draft.title,
      content: draft.content,
      forceOverwrite: true,
    };
    void flush();
  }, [activeBoardId, activeShareToken, conflict, draft, flush]);

  const dismissConflict = useCallback(() => {
    setConflict(null);
    setSaveState("idle");
  }, []);

  const discardPendingSave = useCallback(
    (noteId: string) => {
      if (pendingRef.current?.noteId === noteId) {
        pendingRef.current = null;
        clearRetryTimer();
      }
    },
    [clearRetryTimer]
  );

  return {
    saveState,
    lastSavedAt,
    conflict,
    retrySave: flush,
    keepLocalVersion,
    dismissConflict,
    discardPendingSave,
  };
}
