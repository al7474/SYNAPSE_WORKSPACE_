"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  accessSharedBoard,
  createBoard as createBoardRequest,
  deleteBoard as deleteBoardRequest,
  listBoards,
} from "@/lib/boards-api";
import { mergeBoards } from "@/lib/board-utils";
import { useBoardActionDialog } from "@/hooks/use-board-action-dialog";
import { useBoardSharing } from "@/hooks/use-board-sharing";
import type { Board, BoardPermission, ToastKind } from "@/types/workspace";

export type { BoardAction } from "@/hooks/use-board-action-dialog";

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
  const initialBoardsSessionRef = useRef<string | null>(null);
  const boardActionDialog = useBoardActionDialog({ onStatusChange, pushToast });
  const {
    boardAction,
    boardActionError,
    isBoardActionSubmitting,
    setBoardAction,
    setBoardActionError,
    setIsBoardActionSubmitting,
    reportBoardActionFailure,
    closeBoardAction,
    setCreateBoardName,
    setInviteEmail,
    setInvitePermission,
    resetBoardAction,
  } = boardActionDialog;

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
      setActiveBoardId((currentBoardId) => {
        if (currentBoardId || loadedBoards.length === 0) {
          return currentBoardId;
        }

        return loadedBoards[0].id;
      });
    } catch (error) {
      onStatusChange(error instanceof Error ? error.message : "Failed to load boards");
    } finally {
      setIsBoardsLoading(false);
    }
  }, [onStatusChange, sessionId]);

  useEffect(() => {
    if (!sessionId || initialBoardsSessionRef.current === sessionId) {
      return;
    }

    initialBoardsSessionRef.current = sessionId;
    void loadBoards();
  }, [loadBoards, sessionId]);

  const {
    collaborators,
    isCollaboratorsLoading,
    collaboratorActionEmail,
    loadCollaborators,
    handleShareBoard,
    handleCopyExistingShareLink,
    requestRevokeShareLink,
    submitRevokeShareLink,
    requestGrantAccessByEmail,
    submitGrantAccessByEmail,
    handleUpdateCollaboratorPermission,
    requestRemoveCollaborator,
    submitRemoveCollaborator,
    resetSharing,
  } = useBoardSharing({
    sessionId,
    canManageSharing,
    activeBoard,
    activeBoardId,
    setBoards,
    setActiveShareToken,
    setActivePermission,
    dialog: boardActionDialog,
    onStatusChange,
    pushToast,
  });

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

  const requestCreateBoard = useCallback(() => {
    setBoardActionError("");
    setBoardAction({ kind: "create", name: "Product roadmap" });
  }, [setBoardAction, setBoardActionError]);

  const submitCreateBoard = useCallback(
    async (name: string) => {
      const trimmedName = name.trim();

      if (!trimmedName) {
        setBoardActionError("Board name is required");
        return;
      }

      setIsCreatingBoard(true);

      try {
        const createdBoard = await createBoardRequest(trimmedName);

        setBoards((previousBoards) => [createdBoard, ...previousBoards]);
        setActiveBoardId(createdBoard.id);
        setActiveShareToken(null);
        setActivePermission("edit");
        setBoardAction(null);
        onStatusChange("Board created");
        pushToast("success", "Board created");
      } catch (error) {
        reportBoardActionFailure(error, "Create board failed", "Unable to create board");
      } finally {
        setIsCreatingBoard(false);
      }
    },
    [onStatusChange, pushToast, reportBoardActionFailure, setBoardAction, setBoardActionError]
  );

  const requestDeleteBoard = useCallback(
    (boardToDelete: Board) => {
      if (boardToDelete.ownerId !== sessionId) {
        pushToast("info", "Only board owner can delete this board");
        return;
      }

      setBoardActionError("");
      setBoardAction({ kind: "delete", board: boardToDelete });
    },
    [pushToast, sessionId, setBoardAction, setBoardActionError]
  );

  const submitDeleteBoard = useCallback(
    async (boardToDelete: Board) => {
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

        setBoardAction(null);
        onStatusChange("Board deleted");
        pushToast("success", "Board and related notes deleted");
      } catch (error) {
        reportBoardActionFailure(error, "Delete board failed", "Unable to delete board");
      } finally {
        setDeletingBoardId(null);
      }
    },
    [activeBoardId, boards, loadBoards, onStatusChange, pushToast, reportBoardActionFailure, setBoardAction]
  );

  const submitBoardAction = useCallback(async () => {
    if (!boardAction || isBoardActionSubmitting) {
      return;
    }

    setBoardActionError("");
    setIsBoardActionSubmitting(true);

    try {
      switch (boardAction.kind) {
        case "create":
          await submitCreateBoard(boardAction.name);
          break;
        case "delete":
          await submitDeleteBoard(boardAction.board);
          break;
        case "revoke-share-link":
          await submitRevokeShareLink(boardAction.board);
          break;
        case "invite-collaborator":
          await submitGrantAccessByEmail(boardAction.board, boardAction.email, boardAction.permission);
          break;
        case "remove-collaborator":
          await submitRemoveCollaborator(boardAction.board, boardAction.email);
          break;
      }
    } finally {
      setIsBoardActionSubmitting(false);
    }
  }, [
    boardAction,
    isBoardActionSubmitting,
    setBoardActionError,
    setIsBoardActionSubmitting,
    submitCreateBoard,
    submitDeleteBoard,
    submitGrantAccessByEmail,
    submitRemoveCollaborator,
    submitRevokeShareLink,
  ]);

  const resetBoards = useCallback(() => {
    setBoards([]);
    setActiveBoardId("");
    setActiveShareToken(null);
    setActivePermission("edit");
    resetSharing();
    resetBoardAction();
  }, [resetBoardAction, resetSharing]);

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
    boardAction,
    boardActionError,
    isBoardActionSubmitting,
    loadBoards,
    loadCollaborators,
    selectBoard,
    requestCreateBoard,
    requestDeleteBoard,
    handleShareBoard,
    handleCopyExistingShareLink,
    requestRevokeShareLink,
    requestGrantAccessByEmail,
    handleUpdateCollaboratorPermission,
    requestRemoveCollaborator,
    submitBoardAction,
    closeBoardAction,
    setCreateBoardName,
    setInviteEmail,
    setInvitePermission,
    resetBoards,
  };
}
