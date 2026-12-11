"use client";

import { useCallback, useState } from "react";
import type { Board, BoardPermission, ToastKind } from "@/types/workspace";

export type BoardAction =
  | { kind: "create"; name: string }
  | { kind: "delete"; board: Board }
  | { kind: "revoke-share-link"; board: Board }
  | { kind: "invite-collaborator"; board: Board; email: string; permission: BoardPermission }
  | { kind: "remove-collaborator"; board: Board; email: string };

type UseBoardActionDialogOptions = {
  onStatusChange: (status: string) => void;
  pushToast: (kind: ToastKind, message: string) => void;
};

/** Confirmation dialog state shared by board create, delete, and sharing actions. */
export function useBoardActionDialog({ onStatusChange, pushToast }: UseBoardActionDialogOptions) {
  const [boardAction, setBoardAction] = useState<BoardAction | null>(null);
  const [boardActionError, setBoardActionError] = useState("");
  const [isBoardActionSubmitting, setIsBoardActionSubmitting] = useState(false);

  const reportBoardActionFailure = useCallback(
    (error: unknown, fallbackMessage: string, toastMessage: string) => {
      const message = error instanceof Error ? error.message : fallbackMessage;

      setBoardActionError(message);
      onStatusChange(message);
      pushToast("error", toastMessage);
    },
    [onStatusChange, pushToast]
  );

  const closeBoardAction = useCallback(() => {
    if (isBoardActionSubmitting) {
      return;
    }

    setBoardAction(null);
    setBoardActionError("");
  }, [isBoardActionSubmitting]);

  const setCreateBoardName = useCallback((name: string) => {
    setBoardAction((currentAction) =>
      currentAction?.kind === "create" ? { ...currentAction, name } : currentAction
    );
  }, []);

  const setInviteEmail = useCallback((email: string) => {
    setBoardAction((currentAction) =>
      currentAction?.kind === "invite-collaborator" ? { ...currentAction, email } : currentAction
    );
  }, []);

  const setInvitePermission = useCallback((permission: BoardPermission) => {
    setBoardAction((currentAction) =>
      currentAction?.kind === "invite-collaborator" ? { ...currentAction, permission } : currentAction
    );
  }, []);

  const resetBoardAction = useCallback(() => {
    setBoardAction(null);
    setBoardActionError("");
  }, []);

  return {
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
  };
}

export type BoardActionDialog = ReturnType<typeof useBoardActionDialog>;
