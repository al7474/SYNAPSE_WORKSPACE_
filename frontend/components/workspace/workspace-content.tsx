"use client";

import { Button } from "@/components/ui/button";
import { RefreshCw } from "lucide-react";
import type { ComponentProps } from "react";
import { BoardAccessPanel } from "@/components/workspace/board-access-panel";
import { NoteEditorPanel } from "@/components/workspace/note-editor-panel";
import { NotesGrid } from "@/components/workspace/notes-grid";
import { WorkspaceAgentPanel } from "@/components/workspace/workspace-agent-panel";
import type { Board, BoardCollaborator, BoardPermission, Note, NoteReorder, NoteSaveState } from "@/types/workspace";
import type { NoteImportSource } from "@/lib/notes-api";
import { formatCount } from "@/lib/format-count";

type WorkspaceContentProps = {
  activeBoard: Board | null;
  currentUserEmail: string | null;
  showBoardAccess: boolean;
  collaborators: BoardCollaborator[];
  isCollaboratorsLoading: boolean;
  collaboratorActionEmail: string | null;
  visibleNotes: Note[];
  isLoading: boolean;
  isBoardsLoading: boolean;
  /** Workspace assistant conversation; null while the active board is shown. */
  agentPanel: ComponentProps<typeof WorkspaceAgentPanel> | null;
  canEditBoard: boolean;
  canReorderNotes: boolean;
  isCreating: boolean;
  isImporting: boolean;
  isNoteEditorOpen: boolean;
  selectedId: string;
  selectedNote: Note | null;
  draftTitle: string;
  draftContent: string;
  lastSavedAt: string;
  saveState: NoteSaveState;
  hasSaveConflict: boolean;
  titleFocusNoteId: string | null;
  isDeleting: boolean;
  onRequestDeleteNote: (noteId: string) => void;
  onRefreshBoards: () => void | Promise<void>;
  onCloseBoardAccess: () => void;
  onUpdateCollaboratorPermission: (email: string, permission: BoardPermission) => void | Promise<void>;
  onRemoveCollaborator: (email: string) => void | Promise<void>;
  onSelectNote: (noteId: string) => void;
  onCreateNote: () => void | Promise<void>;
  onImportNote: (source: NoteImportSource) => Promise<boolean>;
  onReorderNote: (reorder: NoteReorder) => void;
  onCloseNote: () => void;
  onDraftTitleChange: (value: string) => void;
  onDraftContentChange: (value: string) => void;
  onRequestDelete: () => void;
  onRetrySave: () => void;
  onKeepLocalVersion: () => void;
  onUseLatestVersion: () => void;
};

export function WorkspaceContent({
  activeBoard,
  currentUserEmail,
  showBoardAccess,
  collaborators,
  isCollaboratorsLoading,
  collaboratorActionEmail,
  visibleNotes,
  isLoading,
  isBoardsLoading,
  agentPanel,
  canEditBoard,
  canReorderNotes,
  isCreating,
  isImporting,
  isNoteEditorOpen,
  selectedId,
  selectedNote,
  draftTitle,
  draftContent,
  lastSavedAt,
  saveState,
  hasSaveConflict,
  titleFocusNoteId,
  isDeleting,
  onRequestDeleteNote,
  onRefreshBoards,
  onCloseBoardAccess,
  onUpdateCollaboratorPermission,
  onRemoveCollaborator,
  onSelectNote,
  onCreateNote,
  onImportNote,
  onReorderNote,
  onCloseNote,
  onDraftTitleChange,
  onDraftContentChange,
  onRequestDelete,
  onRetrySave,
  onKeepLocalVersion,
  onUseLatestVersion,
}: WorkspaceContentProps) {
  const contentLabel = agentPanel
    ? "Workspace assistant"
    : `${activeBoard ? activeBoard.name : "Select a board"} / ${formatCount(visibleNotes.length, "note")}`;

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className={isNoteEditorOpen ? "flex min-w-0 flex-1 flex-col overflow-y-auto p-4" : "min-w-0 flex-1 overflow-y-auto p-4"}>
        {!isNoteEditorOpen && (
          <div className="group mb-4 flex min-h-4.25 items-center justify-between gap-4">
            <p className="min-w-0 truncate text-label uppercase tracking-label-lg text-muted-foreground">
              {contentLabel}
            </p>
            <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
              <Button variant="unstyled"
                type="button"
                className="grid h-7 w-7 place-items-center text-muted-foreground hover:text-foreground"
                onClick={() => void onRefreshBoards()}
                title="Refresh boards"
                aria-label="Refresh boards"
              >
                {isBoardsLoading ? "..." : <RefreshCw size={14} aria-hidden="true" />}
              </Button>
            </div>
          </div>
        )}

        {showBoardAccess && activeBoard && (
          <BoardAccessPanel
            board={activeBoard}
            currentUserEmail={currentUserEmail}
            collaborators={collaborators}
            isLoading={isCollaboratorsLoading}
            collaboratorActionEmail={collaboratorActionEmail}
            onClose={onCloseBoardAccess}
            onUpdatePermission={onUpdateCollaboratorPermission}
            onRemoveCollaborator={onRemoveCollaborator}
          />
        )}

        {!showBoardAccess && (
          isNoteEditorOpen && selectedId ? (
            <div className="flex min-h-0 min-w-0 flex-1 workspace-surface-enter">
              <NoteEditorPanel
                selectedNote={selectedNote}
                draftTitle={draftTitle}
                draftContent={draftContent}
                lastSavedAt={lastSavedAt}
                saveState={saveState}
                hasSaveConflict={hasSaveConflict}
                titleFocusNoteId={titleFocusNoteId}
                canEditBoard={canEditBoard}
                isDeleting={isDeleting}
                onDraftTitleChange={onDraftTitleChange}
                onDraftContentChange={onDraftContentChange}
                onRequestDelete={onRequestDelete}
                onClose={onCloseNote}
                onRetrySave={onRetrySave}
                onKeepLocalVersion={onKeepLocalVersion}
                onUseLatestVersion={onUseLatestVersion}
              />
            </div>
          ) : agentPanel ? (
            <WorkspaceAgentPanel {...agentPanel} />
          ) : (
            <NotesGrid
              notes={visibleNotes}
              isLoading={isLoading}
              canEditBoard={canEditBoard}
              canReorderNotes={canReorderNotes}
              isCreating={isCreating}
              isImporting={isImporting}
              onSelectNote={onSelectNote}
              onCreateNote={onCreateNote}
              onImportNote={onImportNote}
              onReorderNote={onReorderNote}
              onRequestDeleteNote={onRequestDeleteNote}
            />
          )
        )}
      </div>
    </section>
  );
}
