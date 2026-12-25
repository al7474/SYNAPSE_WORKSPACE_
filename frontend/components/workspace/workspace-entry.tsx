"use client";

import { useEffect, useRef, useState } from "react";
import { BoardActionDialogs } from "@/components/workspace/board-action-dialogs";
import { DeleteDemoWorkspaceDialog } from "@/components/workspace/delete-demo-workspace-dialog";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";
import { useBoards } from "@/hooks/use-boards";
import { useNotes } from "@/hooks/use-notes";
import { useWorkspaceAgent } from "@/hooks/use-workspace-agent";
import { changePassword, deleteAccount as deleteUserAccount } from "@/lib/session";
import type { useAuthSession } from "@/hooks/use-auth-session";
import type { useToasts } from "@/hooks/use-toasts";
import type { NoteImportSource } from "@/lib/notes-api";
import type { Board, Note, SessionMode } from "@/types/workspace";

type WorkspaceEntryProps = {
  auth: ReturnType<typeof useAuthSession> & {
    sessionId: string;
    sessionMode: SessionMode;
  };
  pushToast: ReturnType<typeof useToasts>["pushToast"];
  toasts: ReturnType<typeof useToasts>["toasts"];
  onStatusChange: (status: string) => void;
};

export default function WorkspaceEntry({
  auth,
  pushToast,
  toasts,
  onStatusChange,
}: WorkspaceEntryProps) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isProfileSettingsOpen, setIsProfileSettingsOpen] = useState(false);
  const [isNoteEditorOpen, setIsNoteEditorOpen] = useState(false);
  const [isDeletingDemoWorkspace, setIsDeletingDemoWorkspace] = useState(false);
  const [isDemoDeleteDialogOpen, setIsDemoDeleteDialogOpen] = useState(false);
  const [demoDeleteError, setDemoDeleteError] = useState("");
  const [accessBoardId, setAccessBoardId] = useState<string | null>(null);
  const [pendingSearchNote, setPendingSearchNote] = useState<Pick<Note, "id" | "boardId"> | null>(null);
  const [isAgentPanelOpen, setIsAgentPanelOpen] = useState(false);
  const isDeletingDemoWorkspaceRef = useRef(false);
  const canManageSharing = true;

  const boards = useBoards({
    sessionId: auth.sessionId,
    canManageSharing,
    onStatusChange,
    pushToast,
  });

  const notes = useNotes({
    sessionId: auth.sessionId,
    activeBoardId: boards.activeBoardId,
    activeShareToken: boards.activeShareToken,
    canEditBoard: boards.canEditBoard,
    onStatusChange,
    pushToast,
  });

  const agent = useWorkspaceAgent({
    activeShareToken: boards.activeShareToken,
    onStatusChange,
  });

  // Opens a note picked from workspace search once its project's notes have loaded.
  useEffect(() => {
    if (!pendingSearchNote || notes.isLoading || notes.loadedBoardId !== pendingSearchNote.boardId) {
      return;
    }

    if (notes.notes.some((note) => note.id === pendingSearchNote.id)) {
      notes.setSelectedId(pendingSearchNote.id);
      setIsNoteEditorOpen(true);
    } else {
      pushToast("info", "This note is no longer available");
    }

    setPendingSearchNote(null);
  }, [notes.isLoading, notes.loadedBoardId, notes.notes, notes.setSelectedId, pendingSearchNote, pushToast]);

  const handleLogout = () => {
    setIsProfileSettingsOpen(false);
    setIsSidebarOpen(false);
    setIsNoteEditorOpen(false);
    setAccessBoardId(null);
    boards.resetBoards();
    notes.resetNotes();
    agent.resetConversation();
    setIsAgentPanelOpen(false);
    void auth.clearSession();
  };

  const handleChangePassword = async (currentPassword: string, newPassword: string) => {
    await changePassword(currentPassword, newPassword);
    setIsProfileSettingsOpen(false);
    await auth.clearSession();
    onStatusChange("Password changed. Please sign in again.");
  };

  const handleDeleteAccount = async (password: string) => {
    await deleteUserAccount(password);
    setIsProfileSettingsOpen(false);
    await auth.clearSession();
    onStatusChange("Account deleted");
  };

  const handleOpenDeleteDemoWorkspace = () => {
    if (auth.sessionMode !== "guest" || isDeletingDemoWorkspaceRef.current) {
      return;
    }

    setDemoDeleteError("");
    setIsDemoDeleteDialogOpen(true);
  };

  const handleCancelDeleteDemoWorkspace = () => {
    if (isDeletingDemoWorkspaceRef.current) {
      return;
    }

    setDemoDeleteError("");
    setIsDemoDeleteDialogOpen(false);
  };

  const handleDeleteDemoWorkspace = async () => {
    if (auth.sessionMode !== "guest" || isDeletingDemoWorkspaceRef.current) {
      return;
    }

    isDeletingDemoWorkspaceRef.current = true;
    setIsDeletingDemoWorkspace(true);
    setDemoDeleteError("");

    try {
      await auth.deleteDemoWorkspace();

      setIsSidebarOpen(false);
      setIsNoteEditorOpen(false);
      setAccessBoardId(null);
      boards.resetBoards();
      notes.resetNotes();
      agent.resetConversation();
      setIsAgentPanelOpen(false);
      setIsDemoDeleteDialogOpen(false);
      onStatusChange("Demo workspace deleted");
      pushToast("success", "Demo workspace deleted");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to delete demo workspace";
      setDemoDeleteError(message);
      onStatusChange(message);
      pushToast("error", message);
    } finally {
      isDeletingDemoWorkspaceRef.current = false;
      setIsDeletingDemoWorkspace(false);
    }
  };

  const handleSelectBoard = (board: Board) => {
    setIsNoteEditorOpen(false);
    setAccessBoardId(null);
    setPendingSearchNote(null);
    setIsAgentPanelOpen(false);
    boards.selectBoard(board);
  };

  const handleOpenSearchProject = (board: Board) => {
    const knownBoard = boards.boards.find((candidate) => candidate.id === board.id) ?? board;
    handleSelectBoard(knownBoard);
    setIsSidebarOpen(false);
  };

  const handleAskAgent = () => {
    setIsNoteEditorOpen(false);
    setAccessBoardId(null);
    setIsAgentPanelOpen(true);
    void agent.ask();
  };

  const handleResetConversation = () => {
    agent.resetConversation();
    setIsAgentPanelOpen(false);
  };

  const handleOpenSearchNote = (note: Note) => {
    setAccessBoardId(null);

    if (note.boardId === boards.activeBoardId && notes.loadedBoardId === note.boardId) {
      handleSelectNote(note.id);
      return;
    }

    const board = boards.boards.find((candidate) => candidate.id === note.boardId);

    if (!board) {
      pushToast("error", "This project is no longer available");
      return;
    }

    setIsNoteEditorOpen(false);
    boards.selectBoard(board);
    setPendingSearchNote({ id: note.id, boardId: note.boardId });
  };

  const handleShowBoardAccess = (board: Board) => {
    setIsNoteEditorOpen(false);
    setAccessBoardId(board.id);
    setIsAgentPanelOpen(false);
    boards.selectBoard(board);
    setIsSidebarOpen(false);
  };

  const handleConfirmBoardAction = async () => {
    const pendingAction = boards.boardAction;
    const wasActiveBoard =
      pendingAction?.kind === "delete" && pendingAction.board.id === boards.activeBoardId;

    await boards.submitBoardAction();

    if (wasActiveBoard) {
      setIsNoteEditorOpen(false);
      notes.resetNotes();
    }
  };

  const handleSelectNote = (noteId: string) => {
    notes.setSelectedId(noteId);
    setIsNoteEditorOpen(true);
  };

  const handleCreateNote = async () => {
    const created = await notes.handleCreateNote();

    if (created) {
      setIsNoteEditorOpen(true);
    }
  };

  const handleImportNote = async (source: NoteImportSource): Promise<boolean> => {
    const result = await notes.handleImportNote(source);

    if (result) {
      setIsNoteEditorOpen(true);
    }

    return result !== null;
  };

  return (
    <>
    <WorkspaceShell
      header={{
        isSidebarOpen,
        canManageProfile: auth.sessionMode === "user",
        onToggleSidebar: () => setIsSidebarOpen((isOpen) => !isOpen),
        onOpenProfileSettings: () => setIsProfileSettingsOpen(true),
        onLogout: handleLogout,
      }}
      profileSettings={
        auth.sessionMode === "user"
          ? {
              open: isProfileSettingsOpen,
              email: auth.currentUserEmail ?? "",
              emailVerified: auth.emailVerified,
              onClose: () => setIsProfileSettingsOpen(false),
              onChangePassword: handleChangePassword,
              onDeleteAccount: handleDeleteAccount,
            }
          : undefined
      }
      askBar={{
        question: agent.question,
        isAsking: agent.isAsking,
        onQuestionChange: agent.setQuestion,
        onAsk: handleAskAgent,
      }}
      sidebar={{
        boards: boards.boards,
        activeBoardId: boards.activeBoardId,
        sessionId: auth.sessionId,
        sessionMode: auth.sessionMode,
        canManageSharing,
        currentUserEmail: auth.currentUserEmail,
        isSidebarOpen,
        isCreatingBoard: boards.isCreatingBoard,
        deletingBoardId: boards.deletingBoardId,
        isDeletingDemoWorkspace,
        onClose: () => setIsSidebarOpen(false),
        onResetSearch: () => setIsAgentPanelOpen(false),
        onSelectBoard: handleSelectBoard,
        onDeleteBoard: boards.requestDeleteBoard,
        onShareBoard: boards.handleShareBoard,
        onCopyShareLink: boards.handleCopyExistingShareLink,
        onRevokeShareLink: boards.requestRevokeShareLink,
        onShowBoardAccess: handleShowBoardAccess,
        onVerificationRequired: () => {
          pushToast("info", "Verify your email to manage sharing and collaborators");
        },
        onCreateBoard: boards.requestCreateBoard,
        onDeleteDemoWorkspace: handleOpenDeleteDemoWorkspace,
      }}
      content={{
        activeBoard: boards.activeBoard,
        currentUserEmail: auth.currentUserEmail,
        showBoardAccess: accessBoardId === boards.activeBoardId,
        collaborators: boards.collaborators,
        isCollaboratorsLoading: boards.isCollaboratorsLoading,
        collaboratorActionEmail: boards.collaboratorActionEmail,
        visibleNotes: notes.visibleNotes,
        isLoading: notes.isLoading,
        isBoardsLoading: boards.isBoardsLoading,
        canEditBoard: boards.canEditBoard,
        canReorderNotes: notes.canReorderNotes,
        isCreating: notes.isCreating,
        isImporting: notes.isImporting,
        isNoteEditorOpen,
        selectedId: notes.selectedId,
        selectedNote: notes.selectedNote,
        draftTitle: notes.draftTitle,
        draftContent: notes.draftContent,
        lastSavedAt: notes.lastSavedAt,
        saveState: notes.saveState,
        hasSaveConflict: notes.saveConflict !== null,
        titleFocusNoteId: notes.titleFocusNoteId,
        agentPanel: isAgentPanelOpen
          ? {
              turns: agent.turns,
              isAsking: agent.isAsking,
              boards: boards.boards,
              onRetry: (turnId) => void agent.retryTurn(turnId),
              onResetConversation: handleResetConversation,
              onClose: () => setIsAgentPanelOpen(false),
              onOpenNote: handleOpenSearchNote,
              onOpenProject: handleOpenSearchProject,
            }
          : null,
        isDeleting: notes.isDeleting,
        onRequestDeleteNote: notes.requestDeleteNote,
        onRefreshBoards: boards.loadBoards,
        onCloseBoardAccess: () => setAccessBoardId(null),
        onUpdateCollaboratorPermission: boards.handleUpdateCollaboratorPermission,
        onRemoveCollaborator: boards.requestRemoveCollaborator,
        onSelectNote: handleSelectNote,
        onCreateNote: handleCreateNote,
        onImportNote: handleImportNote,
        onReorderNote: notes.handleReorderNote,
        onCloseNote: () => setIsNoteEditorOpen(false),
        onDraftTitleChange: notes.setDraftTitle,
        onDraftContentChange: notes.setDraftContent,
        onRequestDelete: () => notes.requestDeleteNote(notes.selectedId),
        onRetrySave: notes.retrySave,
        onKeepLocalVersion: notes.keepLocalVersion,
        onUseLatestVersion: notes.useLatestVersionAfterConflict,
      }}
      deleteDialog={{
        open: notes.showDeleteConfirm,
        isDeleting: notes.isDeleting,
        noteTitle: notes.pendingDeleteNote?.title ?? null,
        onCancel: notes.cancelDeleteNote,
        onConfirm: notes.handleConfirmDeleteNote,
      }}
      toasts={toasts}
    />
    <DeleteDemoWorkspaceDialog
      open={isDemoDeleteDialogOpen}
      isDeleting={isDeletingDemoWorkspace}
      error={demoDeleteError}
      onCancel={handleCancelDeleteDemoWorkspace}
      onConfirm={handleDeleteDemoWorkspace}
    />
    <BoardActionDialogs
      action={boards.boardAction}
      isSubmitting={boards.isBoardActionSubmitting}
      error={boards.boardActionError}
      onClose={boards.closeBoardAction}
      onSubmit={handleConfirmBoardAction}
      onCreateNameChange={boards.setCreateBoardName}
      onInviteEmailChange={boards.setInviteEmail}
      onInvitePermissionChange={boards.setInvitePermission}
    />
    </>
  );
}
