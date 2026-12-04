"use client";

import { useEffect } from "react";
import { openNoteSubscription } from "@/lib/note-subscription";
import type { Note } from "@/types/workspace";

type UseNoteSubscriptionsOptions = {
  sessionId: string;
  activeBoardId: string;
  activeShareToken: string | null;
  onNoteUpdated: (note: Note) => void;
  onNoteDeleted: (noteId: string) => void;
  onError: () => void;
};

export function useNoteSubscriptions({
  sessionId,
  activeBoardId,
  activeShareToken,
  onNoteUpdated,
  onNoteDeleted,
  onError,
}: UseNoteSubscriptionsOptions): void {
  useEffect(() => {
    if (!sessionId || !activeBoardId) {
      return;
    }

    const handleUpdatedMessage = (event: Event) => {
      try {
        const payload = JSON.parse((event as MessageEvent<string>).data) as {
          data?: { noteUpdated?: Note };
        };
        const note = payload.data?.noteUpdated;

        if (note) {
          onNoteUpdated(note);
        }
      } catch {
        onError();
      }
    };

    const handleDeletedMessage = (event: Event) => {
      try {
        const payload = JSON.parse((event as MessageEvent<string>).data) as {
          data?: { noteDeleted?: string };
        };
        const deletedNoteId = payload.data?.noteDeleted;

        if (deletedNoteId) {
          onNoteDeleted(deletedNoteId);
        }
      } catch {
        onError();
      }
    };

    const stopUpdatedSubscription = openNoteSubscription({
      boardId: activeBoardId,
      shareToken: activeShareToken,
      eventName: "noteUpdated",
      onMessage: handleUpdatedMessage,
      onError,
    });
    const stopDeletedSubscription = openNoteSubscription({
      boardId: activeBoardId,
      shareToken: activeShareToken,
      eventName: "noteDeleted",
      onMessage: handleDeletedMessage,
      onError,
    });

    return () => {
      stopUpdatedSubscription();
      stopDeletedSubscription();
    };
  }, [
    activeBoardId,
    activeShareToken,
    onError,
    onNoteDeleted,
    onNoteUpdated,
    sessionId,
  ]);
}
