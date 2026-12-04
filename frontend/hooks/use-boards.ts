"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  accessSharedBoard,
  createBoard as createBoardRequest,
  createShareLink as createShareLinkRequest,
  deleteBoard as deleteBoardRequest,
  listBoardCollaborators,
  listBoards,
  removeBoardCollaborator as removeBoardCollaboratorRequest,
  revokeShareLink as revokeShareLinkRequest,
  setBoardCollaborator as setBoardCollaboratorRequest,
} from "@/lib/boards-api";
import { buildShareLink, mergeBoards } from "@/lib/board-utils";
import type {
  Board,
  BoardCollaborator,
  BoardPermission,
  ToastKind,
} from "@/types/workspace";

type UseBoardsOptions = {
  sessionId: string;
  canManageSharing: boolean;
  onStatusChange: (status: string) => void;
  pushToast: (kind: ToastKind, message: string) => void;
};

function readShareTokenFromLocation(): string | null {
  return new URLSearchParams(window.location.hash.slice(1)).get("share");
}

function clearShareTokenFromLocation(): void {
  const url = new URL(window.location.href);
  const hashParameters = new URLSearchParams(url.hash.slice(1));

  if (!hashParameters.has("share")) {
    return;
  }

  hashParameters.delete("share");
  const nextHash = hashParameters.toString();
  const nextUrl = `${url.pathname}${url.search}${nextHash ? `#${nextHash}` : ""}`;
  window.history.replaceState(window.history.state, document.title, nextUrl);
}

export function useBoards({ sessionId, canManageSharing, onStatusChange, pushToast }: UseBoardsOptions) {
  const [boards, setBoards] = useState<Board[]>([]);
  const [activeBoardId, setActiveBoardId] = useState("");
  const [activeShareToken, setActiveShareToken] = useState<string | null>(null);
  const [activePermission, setActivePermission] = useState<BoardPermission>("edit");
  const [isBoardsLoading, setIsBoardsLoading] = useState(false);
  const [isCreatingBoard, setIsCreatingBoard] = useState(false);
  const [deletingBoardId, setDeletingBoardId] = useState<string | null>(null);
  const [collaborators, setCollaborators] = useState<BoardCollaborator[]>([]);
  const [isCollaboratorsLoading, setIsCollaboratorsLoading] = useState(false);
  const [collaboratorActionEmail, setCollaboratorActionEmail] = useState<string | null>(null);

  const activeBoard = useMemo(
    () => boards.find((board) => board.id === activeBoardId) || null,
    [activeBoardId, boards]
  );

  const canEditBoard = useMemo(() => {
    if (!activeBoard) {
      return false;
    }

    if (activeBoard.ownerId === sessionId) {
      return true;
    }

    return activePermission === "edit";
  }, [activeBoard, activePermission, sessionId]);

  const loadBoards = useCallback(async () => {
    if (!sessionId) {
      return;
    }

    setIsBoardsLoading(true);

    try {
      const loadedBoards = await listBoards();

      setBoards(loadedBoards);

      if (!activeBoardId && loadedBoards.length > 0) {
        setActiveBoardId(loadedBoards[0].id);
        setActiveShareToken(null);
        setActivePermission("edit");
      }
    } catch (error) {
      onStatusChange(error instanceof Error ? error.message : "Failed to load boards");
    } finally {
      setIsBoardsLoading(false);
    }
  }, [activeBoardId, onStatusChange, sessionId]);

  const loadCollaborators = useCallback(async () => {
    if (!canManageSharing || !activeBoard || activeBoard.ownerId !== sessionId) {
      setCollaborators([]);
      return;
    }

    setIsCollaboratorsLoading(true);

    try {
      setCollaborators(await listBoardCollaborators(activeBoard.id));
    } catch (error) {
      onStatusChange(error instanceof Error ? error.message : "Unable to load collaborators");
    } finally {
      setIsCollaboratorsLoading(false);
    }
  }, [activeBoard, canManageSharing, onStatusChange, sessionId]);

  useEffect(() => {
    void loadBoards();
  }, [loadBoards]);

  useEffect(() => {
    void loadCollaborators();
  }, [loadCollaborators]);

  useEffect(() => {
    if (!sessionId || boards.length === 0) {
      return;
    }

    const shareToken = readShareTokenFromLocation();

    if (!shareToken) {
      return;
    }

    void (async () => {
      try {
        const sharedAccess = await accessSharedBoard(shareToken);

        setBoards((previousBoards) => mergeBoards(previousBoards, sharedAccess.board));
        setActiveBoardId(sharedAccess.board.id);
        setActiveShareToken(shareToken);
        setActivePermission(sharedAccess.permission);
        clearShareTokenFromLocation();
        onStatusChange(
          sharedAccess.permission === "edit"
            ? "Shared board opened with edit access"
            : "Shared board opened in read-only mode"
        );
      } catch (error) {
        onStatusChange(error instanceof Error ? error.message : "Unable to open shared board");
      }
    })();
  }, [boards.length, onStatusChange, sessionId]);

  const selectBoard = useCallback(
    (board: Board) => {
      setActiveBoardId(board.id);

      if (board.ownerId === sessionId) {
        setActiveShareToken(null);
        setActivePermission("edit");
      }
    },
    [sessionId]
  );

  const handleCreateBoard = useCallback(async () => {
    const name = window.prompt("Board name", "Product roadmap");

    if (!name?.trim()) {
      return;
    }

    setIsCreatingBoard(true);

    try {
      const createdBoard = await createBoardRequest(name.trim());

      setBoards((previousBoards) => [createdBoard, ...previousBoards]);
      setActiveBoardId(createdBoard.id);
      setActiveShareToken(null);
      setActivePermission("edit");
      onStatusChange("Board created");
      pushToast("success", "Board created");
    } catch (error) {
      onStatusChange(error instanceof Error ? error.message : "Create board failed");
      pushToast("error", "Unable to create board");
    } finally {
      setIsCreatingBoard(false);
    }
  }, [onStatusChange, pushToast, sessionId]);

  const handleDeleteBoard = useCallback(
    async (boardToDelete: Board) => {
      if (boardToDelete.ownerId !== sessionId) {
        pushToast("info", "Only board owner can delete this board");
        return;
      }

      const shouldDelete = window.confirm(
        `Delete board "${boardToDelete.name}"? This will permanently delete the board and all notes inside it.`
      );

      if (!shouldDelete) {
        return;
      }

      setDeletingBoardId(boardToDelete.id);

      try {
        const deleted = await deleteBoardRequest(boardToDelete.id);

        if (!deleted) {
          throw new Error("Board could not be deleted");
        }

        const nextBoards = boards.filter((board) => board.id !== boardToDelete.id);
        setBoards(nextBoards);

        if (boardToDelete.id === activeBoardId) {
          setActiveShareToken(null);
          setActivePermission("edit");
          setActiveBoardId(nextBoards[0]?.id ?? "");
        }

        if (nextBoards.length === 0) {
          await loadBoards();
        }

        onStatusChange("Board deleted");
        pushToast("success", "Board and related notes deleted");
      } catch (error) {
        onStatusChange(error instanceof Error ? error.message : "Delete board failed");
        pushToast("error", "Unable to delete board");
      } finally {
        setDeletingBoardId(null);
      }
    },
    [activeBoardId, boards, loadBoards, onStatusChange, pushToast, sessionId]
  );

  const handleShareBoard = useCallback(async (boardToShare?: Board, permission: BoardPermission = "view") => {
    const targetBoard = boardToShare ?? activeBoard;

    if (!targetBoard) {
      return;
    }

    if (!canManageSharing) {
      pushToast("info", "Verify your email to create share links");
      return;
    }

    if (targetBoard.ownerId !== sessionId) {
      pushToast("info", "Only board owner can regenerate share links");
      return;
    }

    try {
      const shareToken = await createShareLinkRequest(targetBoard.id, permission);

      const link = buildShareLink(shareToken);
      await navigator.clipboard.writeText(link);

      setBoards((previousBoards) =>
        previousBoards.map((board) =>
          board.id === targetBoard.id
              ? {
                  ...board,
                  shareLinkActive: true,
                  shareToken,
                  sharePermission: permission,
                }
            : board
        )
      );

      pushToast("success", "Share link copied to clipboard");
      onStatusChange(`Share link ready (${permission})`);
    } catch (error) {
      onStatusChange(error instanceof Error ? error.message : "Share link failed");
      pushToast("error", "Unable to create share link");
    }
  }, [activeBoard, canManageSharing, onStatusChange, pushToast, sessionId]);

  const handleCopyExistingShareLink = useCallback(async (boardToCopy?: Board) => {
    const targetBoard = boardToCopy ?? activeBoard;

    if (!canManageSharing) {
      pushToast("info", "Verify your email to copy share links");
      return;
    }

    if (!targetBoard?.shareToken) {
      pushToast(
        "info",
        targetBoard?.shareLinkActive
          ? "Generate a new link to copy"
          : "This board has no share link yet"
      );
      return;
    }

    try {
      await navigator.clipboard.writeText(buildShareLink(targetBoard.shareToken));
      onStatusChange("Share link copied again");
      pushToast("success", "Share link copied");
    } catch {
      pushToast("error", "Unable to copy share link");
    }
  }, [activeBoard, canManageSharing, onStatusChange, pushToast]);

  const handleRevokeShareLink = useCallback(
    async (boardToRevoke?: Board) => {
      const targetBoard = boardToRevoke ?? activeBoard;

      if (!canManageSharing) {
        pushToast("info", "Verify your email to revoke share links");
        return;
      }

      if (!targetBoard || targetBoard.ownerId !== sessionId) {
        pushToast("info", "Only board owner can revoke share links");
        return;
      }

      if (!targetBoard.shareLinkActive) {
        pushToast("info", "This board has no active share link");
        return;
      }

      if (!window.confirm(`Revoke the share link for "${targetBoard.name}"?`)) {
        return;
      }

      try {
        const revoked = await revokeShareLinkRequest(targetBoard.id);

        if (!revoked) {
          throw new Error("Share link could not be revoked");
        }

        setBoards((previousBoards) =>
          previousBoards.map((board) =>
            board.id === targetBoard.id
              ? { ...board, shareLinkActive: false, shareToken: null }
              : board
          )
        );

        if (activeBoardId === targetBoard.id) {
          setActiveShareToken(null);
          setActivePermission("edit");
        }

        onStatusChange("Share link revoked");
        pushToast("success", "Share link revoked");
      } catch (error) {
        onStatusChange(error instanceof Error ? error.message : "Unable to revoke share link");
        pushToast("error", "Unable to revoke share link");
      }
    },
    [activeBoard, activeBoardId, canManageSharing, onStatusChange, pushToast, sessionId]
  );

  const handleGrantAccessByEmail = useCallback(async () => {
    if (!canManageSharing) {
      pushToast("info", "Verify your email to manage collaborators");
      return;
    }

    if (!activeBoard || activeBoard.ownerId !== sessionId) {
      pushToast("info", "Only board owner can grant email access");
      return;
    }

    const email = window.prompt("Collaborator email", "")?.trim().toLowerCase();

    if (!email || !email.includes("@")) {
      pushToast("error", "Please provide a valid email");
      return;
    }

    const permissionInput = window.prompt("Permission: view or edit", "view")?.trim().toLowerCase();

    if (permissionInput !== "view" && permissionInput !== "edit") {
      pushToast("error", "Permission must be view or edit");
      return;
    }

    const permission = permissionInput as BoardPermission;

    try {
      await setBoardCollaboratorRequest(activeBoard.id, email, permission);

      pushToast("success", `Access updated for ${email}`);
      onStatusChange(`Collaborator ${email} -> ${permission}`);
      await loadCollaborators();
    } catch (error) {
      onStatusChange(error instanceof Error ? error.message : "Unable to grant access");
      pushToast("error", "Unable to grant access");
    }
  }, [activeBoard, canManageSharing, loadCollaborators, onStatusChange, pushToast, sessionId]);

  const handleUpdateCollaboratorPermission = useCallback(
    async (email: string, permission: BoardPermission) => {
      if (!canManageSharing) {
        pushToast("info", "Verify your email to manage collaborators");
        return;
      }

      if (!activeBoard || activeBoard.ownerId !== sessionId) {
        pushToast("info", "Only board owner can update collaborator access");
        return;
      }

      setCollaboratorActionEmail(email);

      try {
        const updatedCollaborator = await setBoardCollaboratorRequest(
          activeBoard.id,
          email,
          permission
        );

        setCollaborators((previousCollaborators) =>
          previousCollaborators.map((collaborator) =>
            collaborator.email === email ? updatedCollaborator : collaborator
          )
        );
        pushToast("success", `Access updated for ${email}`);
        onStatusChange(`Collaborator ${email} -> ${permission}`);
      } catch (error) {
        onStatusChange(error instanceof Error ? error.message : "Unable to update collaborator access");
        pushToast("error", "Unable to update collaborator access");
      } finally {
        setCollaboratorActionEmail(null);
      }
    },
    [activeBoard, canManageSharing, onStatusChange, pushToast, sessionId]
  );

  const handleRemoveCollaborator = useCallback(
    async (email: string) => {
      if (!canManageSharing) {
        pushToast("info", "Verify your email to manage collaborators");
        return;
      }

      if (!activeBoard || activeBoard.ownerId !== sessionId) {
        return;
      }

      const shouldRemove = window.confirm(`Remove ${email} from this board?`);

      if (!shouldRemove) {
        return;
      }

      setCollaboratorActionEmail(email);

      try {
        const removed = await removeBoardCollaboratorRequest(activeBoard.id, email);

        if (!removed) {
          throw new Error("Collaborator not removed");
        }

        setCollaborators((previousCollaborators) =>
          previousCollaborators.filter((collaborator) => collaborator.email !== email)
        );
        pushToast("success", `Removed ${email}`);
      } catch (error) {
        onStatusChange(error instanceof Error ? error.message : "Unable to remove collaborator");
        pushToast("error", "Unable to remove collaborator");
      } finally {
        setCollaboratorActionEmail(null);
      }
    },
    [activeBoard, canManageSharing, onStatusChange, pushToast, sessionId]
  );

  const resetBoards = useCallback(() => {
    setBoards([]);
    setActiveBoardId("");
    setActiveShareToken(null);
    setActivePermission("edit");
    setCollaborators([]);
    setCollaboratorActionEmail(null);
  }, []);

  return {
    boards,
    activeBoard,
    activeBoardId,
    activeShareToken,
    activePermission,
    canEditBoard,
    isBoardsLoading,
    isCreatingBoard,
    deletingBoardId,
    collaborators,
    isCollaboratorsLoading,
    collaboratorActionEmail,
    loadBoards,
    loadCollaborators,
    selectBoard,
    handleCreateBoard,
    handleDeleteBoard,
    handleShareBoard,
    handleCopyExistingShareLink,
    handleRevokeShareLink,
    handleGrantAccessByEmail,
    handleUpdateCollaboratorPermission,
    handleRemoveCollaborator,
    resetBoards,
  };
}
