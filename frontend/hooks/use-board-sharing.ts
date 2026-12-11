"use client";

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import {
  createShareLink as createShareLinkRequest,
  listBoardCollaborators,
  removeBoardCollaborator as removeBoardCollaboratorRequest,
  revokeShareLink as revokeShareLinkRequest,
  setBoardCollaborator as setBoardCollaboratorRequest,
} from "@/lib/boards-api";
import { buildShareLink } from "@/lib/board-utils";
import type { BoardActionDialog } from "@/hooks/use-board-action-dialog";
import type { Board, BoardCollaborator, BoardPermission, ToastKind } from "@/types/workspace";

type UseBoardSharingOptions = {
  sessionId: string;
  canManageSharing: boolean;
  activeBoard: Board | null;
  activeBoardId: string;
  setBoards: Dispatch<SetStateAction<Board[]>>;
  setActiveShareToken: Dispatch<SetStateAction<string | null>>;
  setActivePermission: Dispatch<SetStateAction<BoardPermission>>;
  dialog: BoardActionDialog;
  onStatusChange: (status: string) => void;
  pushToast: (kind: ToastKind, message: string) => void;
};

/** Share links and collaborator access for boards; the active board is owned by useBoards. */
export function useBoardSharing({
  sessionId,
  canManageSharing,
  activeBoard,
  activeBoardId,
  setBoards,
  setActiveShareToken,
  setActivePermission,
  dialog,
  onStatusChange,
  pushToast,
}: UseBoardSharingOptions) {
  const [collaborators, setCollaborators] = useState<BoardCollaborator[]>([]);
  const [isCollaboratorsLoading, setIsCollaboratorsLoading] = useState(false);
  const [collaboratorActionEmail, setCollaboratorActionEmail] = useState<string | null>(null);
  const {
    setBoardAction,
    setBoardActionError,
    reportBoardActionFailure,
  } = dialog;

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
    void loadCollaborators();
  }, [loadCollaborators]);

  const handleShareBoard = useCallback(
    async (boardToShare?: Board, permission: BoardPermission = "view") => {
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
    },
    [activeBoard, canManageSharing, onStatusChange, pushToast, sessionId, setBoards]
  );

  const handleCopyExistingShareLink = useCallback(
    async (boardToCopy?: Board) => {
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
    },
    [activeBoard, canManageSharing, onStatusChange, pushToast]
  );

  const requestRevokeShareLink = useCallback(
    (boardToRevoke?: Board) => {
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

      setBoardActionError("");
      setBoardAction({ kind: "revoke-share-link", board: targetBoard });
    },
    [activeBoard, canManageSharing, pushToast, sessionId, setBoardAction, setBoardActionError]
  );

  const submitRevokeShareLink = useCallback(
    async (targetBoard: Board) => {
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

        setBoardAction(null);
        onStatusChange("Share link revoked");
        pushToast("success", "Share link revoked");
      } catch (error) {
        reportBoardActionFailure(error, "Unable to revoke share link", "Unable to revoke share link");
      }
    },
    [
      activeBoardId,
      onStatusChange,
      pushToast,
      reportBoardActionFailure,
      setActivePermission,
      setActiveShareToken,
      setBoardAction,
      setBoards,
    ]
  );

  const requestGrantAccessByEmail = useCallback(() => {
    if (!canManageSharing) {
      pushToast("info", "Verify your email to manage collaborators");
      return;
    }

    if (!activeBoard || activeBoard.ownerId !== sessionId) {
      pushToast("info", "Only board owner can grant email access");
      return;
    }

    setBoardActionError("");
    setBoardAction({
      kind: "invite-collaborator",
      board: activeBoard,
      email: "",
      permission: "view",
    });
  }, [activeBoard, canManageSharing, pushToast, sessionId, setBoardAction, setBoardActionError]);

  const submitGrantAccessByEmail = useCallback(
    async (targetBoard: Board, emailInput: string, permission: BoardPermission) => {
      const email = emailInput.trim().toLowerCase();

      if (!email || !email.includes("@")) {
        setBoardActionError("Please provide a valid email");
        pushToast("error", "Please provide a valid email");
        return;
      }

      try {
        await setBoardCollaboratorRequest(targetBoard.id, email, permission);

        setBoardAction(null);
        pushToast("success", `Access updated for ${email}`);
        onStatusChange(`Collaborator ${email} -> ${permission}`);
        await loadCollaborators();
      } catch (error) {
        reportBoardActionFailure(error, "Unable to grant access", "Unable to grant access");
      }
    },
    [
      loadCollaborators,
      onStatusChange,
      pushToast,
      reportBoardActionFailure,
      setBoardAction,
      setBoardActionError,
    ]
  );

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

  const requestRemoveCollaborator = useCallback(
    (email: string) => {
      if (!canManageSharing) {
        pushToast("info", "Verify your email to manage collaborators");
        return;
      }

      if (!activeBoard || activeBoard.ownerId !== sessionId) {
        return;
      }

      setBoardActionError("");
      setBoardAction({ kind: "remove-collaborator", board: activeBoard, email });
    },
    [activeBoard, canManageSharing, pushToast, sessionId, setBoardAction, setBoardActionError]
  );

  const submitRemoveCollaborator = useCallback(
    async (targetBoard: Board, email: string) => {
      setCollaboratorActionEmail(email);

      try {
        const removed = await removeBoardCollaboratorRequest(targetBoard.id, email);

        if (!removed) {
          throw new Error("Collaborator not removed");
        }

        setCollaborators((previousCollaborators) =>
          previousCollaborators.filter((collaborator) => collaborator.email !== email)
        );
        setBoardAction(null);
        pushToast("success", `Removed ${email}`);
      } catch (error) {
        reportBoardActionFailure(error, "Unable to remove collaborator", "Unable to remove collaborator");
      } finally {
        setCollaboratorActionEmail(null);
      }
    },
    [pushToast, reportBoardActionFailure, setBoardAction]
  );

  const resetSharing = useCallback(() => {
    setCollaborators([]);
    setCollaboratorActionEmail(null);
  }, []);

  return {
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
  };
}
