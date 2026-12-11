"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { X } from "lucide-react";
import { NoteTaskProgress } from "@/components/workspace/note-task-progress";
import dynamic from "next/dynamic";
import type { Note, NoteSaveState } from "@/types/workspace";

const BlockNoteEditorClient = dynamic(
  () => import("@/components/editor/blocknote-editor-client").then((module) => module.BlockNoteEditorClient),
  {
    ssr: false,
    loading: () => <div className="min-h-80 animate-pulse bg-surface-sunken" aria-label="Loading note editor" />,
  }
);

type NoteEditorPanelProps = {
  selectedNote: Note | null;
  draftTitle: string;
  draftContent: string;
  lastSavedAt: string;
  saveState: NoteSaveState;
  hasSaveConflict: boolean;
  titleFocusNoteId: string | null;
  canEditBoard: boolean;
  isDeleting: boolean;
  onDraftTitleChange: (value: string) => void;
  onDraftContentChange: (value: string) => void;
  onRequestDelete: () => void;
  onClose: () => void;
  onRetrySave: () => void;
  onKeepLocalVersion: () => void;
  onUseLatestVersion: () => void;
};

function describeSaveState(saveState: NoteSaveState, lastSavedAt: string): string {
  switch (saveState) {
    case "unsaved":
      return "Unsaved changes";
    case "saving":
      return "Saving...";
    case "offline":
      return "Offline. Changes will save when you reconnect";
    case "error":
      return "Could not save";
    case "conflict":
      return "Changed elsewhere";
    case "saved":
      return lastSavedAt ? `Saved at ${lastSavedAt}` : "All changes saved";
    case "idle":
      return lastSavedAt ? `Saved at ${lastSavedAt}` : "Up to date";
  }
}

export function NoteEditorPanel({
  selectedNote,
  draftTitle,
  draftContent,
  lastSavedAt,
  saveState,
  hasSaveConflict,
  titleFocusNoteId,
  canEditBoard,
  isDeleting,
  onDraftTitleChange,
  onDraftContentChange,
  onRequestDelete,
  onClose,
  onRetrySave,
  onKeepLocalVersion,
  onUseLatestVersion,
}: NoteEditorPanelProps) {
  const titleInputRef = useRef<HTMLInputElement>(null);

  // A freshly created note starts with its placeholder title selected, ready to be replaced.
  useEffect(() => {
    if (titleFocusNoteId && titleFocusNoteId === selectedNote?.id) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [selectedNote?.id, titleFocusNoteId]);

  return (
    <div className="note-editor-surface flex min-h-0 min-w-0 flex-1 flex-col border border-border-strong p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-2 text-label uppercase tracking-label-lg text-muted-foreground">Note editor</p>
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-strong">
            <span>{selectedNote?.embeddingPending ? "AI indexing queued" : "AI indexed"}</span>
            <span>•</span>
            <span data-testid="autosave-status" role="status" aria-live="polite">
              {describeSaveState(saveState, lastSavedAt)}
            </span>
            {saveState === "error" && (
              <Button
                variant="outline"
                type="button"
                className="px-2 py-0.5 text-xs"
                onClick={onRetrySave}
              >
                Retry
              </Button>
            )}
            {!canEditBoard && <span>• Read only</span>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="unstyled"
            type="button"
            className="border border-danger-border px-3 py-1.5 text-xs text-danger-soft disabled:opacity-60"
            onClick={onRequestDelete}
            disabled={isDeleting || !canEditBoard}
          >
            {isDeleting ? "Deleting..." : "Delete"}
          </Button>
          <Button variant="unstyled"
            type="button"
            className="grid h-8 w-8 place-items-center border border-border-strong text-muted-foreground hover:border-neutral-strong hover:text-foreground"
            onClick={onClose}
            title="Close note and return to board"
            aria-label="Close note and return to board"
          >
            <X size={16} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {hasSaveConflict && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 border border-danger-border px-4 py-3 text-sm text-danger-soft">
          <span>
            Someone else changed this note. Keep your version to overwrite theirs, or load the latest version and discard your edits.
          </span>
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" type="button" onClick={onUseLatestVersion}>
              Load latest
            </Button>
            <Button variant="default" type="button" onClick={onKeepLocalVersion}>
              Keep my version
            </Button>
          </div>
        </div>
      )}

      <div className="mb-4">
        <label
          htmlFor="note-goal-title"
          className="mb-2 block text-label uppercase tracking-label-lg text-muted-foreground"
        >
          Project goal
        </label>
        <Input variant="unstyled"
          ref={titleInputRef}
          id="note-goal-title"
          value={draftTitle}
          onChange={(event) => onDraftTitleChange(event.target.value)}
          placeholder="Describe the intended outcome"
          disabled={!canEditBoard}
          autoFocus
          aria-label="Note title"
          className="note-editor-field mb-3 h-14 min-w-0 w-full border border-border-strong px-4 text-xl font-medium text-bright outline-none placeholder:text-placeholder-muted focus:border-focus-muted sm:text-2xl"
        />
        <NoteTaskProgress markdown={draftContent} />
      </div>

      <div
        className="note-editor-field min-h-80 min-w-0 flex-1 overflow-y-auto border border-border-strong text-sm leading-6 text-bright"
        aria-label="Note description"
      >
        {selectedNote && (
          <BlockNoteEditorClient
            key={selectedNote.id}
            noteId={selectedNote.id}
            markdown={draftContent}
            editable={canEditBoard}
            onMarkdownChange={onDraftContentChange}
          />
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Notes are saved as Markdown, so rich formatting such as colors or custom blocks is not kept.
      </p>
    </div>
  );
}
