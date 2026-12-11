"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { Input } from "@/components/ui/input";
import type { BoardAction } from "@/hooks/use-boards";
import type { BoardPermission } from "@/types/workspace";

type BoardActionDialogsProps = {
  action: BoardAction | null;
  isSubmitting: boolean;
  error: string;
  onClose: () => void;
  onSubmit: () => void | Promise<void>;
  onCreateNameChange: (name: string) => void;
  onInviteEmailChange: (email: string) => void;
  onInvitePermissionChange: (permission: BoardPermission) => void;
};

type BoardActionCopy = {
  title: string;
  description: string;
  submitLabel: string;
  submittingLabel: string;
  isDestructive: boolean;
};

const TITLE_ID = "board-action-dialog-title";
const DESCRIPTION_ID = "board-action-dialog-description";

function getBoardActionCopy(action: BoardAction): BoardActionCopy {
  switch (action.kind) {
    case "create":
      return {
        title: "Create board",
        description: "Choose a name for your new board.",
        submitLabel: "Create",
        submittingLabel: "Creating...",
        isDestructive: false,
      };
    case "delete":
      return {
        title: "Delete board?",
        description: `Delete "${action.board.name}" permanently? All notes inside it will be deleted too. This action cannot be undone.`,
        submitLabel: "Delete",
        submittingLabel: "Deleting...",
        isDestructive: true,
      };
    case "revoke-share-link":
      return {
        title: "Revoke share link?",
        description: `Anyone using the current link to "${action.board.name}" will lose access.`,
        submitLabel: "Revoke",
        submittingLabel: "Revoking...",
        isDestructive: true,
      };
    case "invite-collaborator":
      return {
        title: "Invite collaborator",
        description: `Grant access to "${action.board.name}" by email.`,
        submitLabel: "Grant access",
        submittingLabel: "Granting...",
        isDestructive: false,
      };
    case "remove-collaborator":
      return {
        title: "Remove collaborator?",
        description: `Remove ${action.email} from "${action.board.name}"?`,
        submitLabel: "Remove",
        submittingLabel: "Removing...",
        isDestructive: true,
      };
  }
}

export function BoardActionDialogs({
  action,
  isSubmitting,
  error,
  onClose,
  onSubmit,
  onCreateNameChange,
  onInviteEmailChange,
  onInvitePermissionChange,
}: BoardActionDialogsProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const isOpen = action !== null;
  const copy = action ? getBoardActionCopy(action) : null;

  useEffect(() => {
    const dialog = dialogRef.current;

    if (!dialog) {
      return;
    }

    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  return (
    <dialog
      ref={dialogRef}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto border border-overlay/10 bg-card p-0 text-foreground shadow-2xl backdrop:bg-background/80"
      aria-labelledby={TITLE_ID}
      aria-describedby={DESCRIPTION_ID}
      onCancel={(event) => {
        event.preventDefault();

        if (!isSubmitting) {
          onClose();
        }
      }}
    >
      {action && copy && (
        <form
          className="p-6"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();

            if (!isSubmitting) {
              void onSubmit();
            }
          }}
        >
          <Heading level={2} id={TITLE_ID} className="text-sm text-foreground">
            {copy.title}
          </Heading>
          <p id={DESCRIPTION_ID} className="mt-2 text-sm text-muted-foreground">
            {copy.description}
          </p>

          {action.kind === "create" && (
            <div className="mt-4">
              <label htmlFor="board-action-name" className="block text-label text-muted-foreground">
                Board name
              </label>
              <Input
                id="board-action-name"
                className="mt-1"
                value={action.name}
                onChange={(event) => onCreateNameChange(event.target.value)}
                disabled={isSubmitting}
              />
            </div>
          )}

          {action.kind === "invite-collaborator" && (
            <div className="mt-4 space-y-3">
              <div>
                <label htmlFor="board-action-email" className="block text-label text-muted-foreground">
                  Collaborator email
                </label>
                <Input
                  id="board-action-email"
                  type="email"
                  autoComplete="off"
                  placeholder="name@example.com"
                  className="mt-1"
                  value={action.email}
                  onChange={(event) => onInviteEmailChange(event.target.value)}
                  disabled={isSubmitting}
                />
              </div>
              <div>
                <label htmlFor="board-action-permission" className="block text-label text-muted-foreground">
                  Permission
                </label>
                <select
                  id="board-action-permission"
                  value={action.permission}
                  onChange={(event) =>
                    onInvitePermissionChange(event.target.value === "edit" ? "edit" : "view")
                  }
                  disabled={isSubmitting}
                  className="mt-1 h-9 w-full border border-overlay/10 bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <option value="view">View</option>
                  <option value="edit">Edit</option>
                </select>
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="mt-4 border border-danger/30 px-3 py-2 text-label text-danger-foreground">
              {error}
            </p>
          )}

          <div className="mt-6 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={copy.isDestructive ? "destructive" : "default"}
              disabled={isSubmitting}
            >
              {isSubmitting ? copy.submittingLabel : copy.submitLabel}
            </Button>
          </div>
        </form>
      )}
    </dialog>
  );
}
