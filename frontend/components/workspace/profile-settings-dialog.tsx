"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type ProfileSettingsDialogProps = {
  open: boolean;
  email: string;
  emailVerified: boolean;
  onClose: () => void;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onDeleteAccount: (password: string) => Promise<void>;
};

export function ProfileSettingsDialog({
  open,
  email,
  emailVerified,
  onClose,
  onChangePassword,
  onDeleteAccount,
}: ProfileSettingsDialogProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [isDeleteConfirmationOpen, setIsDeleteConfirmationOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  if (!open) {
    return null;
  }

  const handleChangePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordError("");
    setIsChangingPassword(true);

    try {
      await onChangePassword(currentPassword, newPassword);
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : "Unable to change password");
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleDeleteAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDeleteError("");
    setIsDeletingAccount(true);

    try {
      await onDeleteAccount(deletePassword);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Unable to delete account");
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const handleCancelDelete = () => {
    setIsDeleteConfirmationOpen(false);
    setDeletePassword("");
    setDeleteConfirmation("");
    setDeleteError("");
  };

  const isBusy = isChangingPassword || isDeletingAccount;

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-background/80 p-4 backdrop-blur-sm">
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-settings-title"
        className="my-auto max-h-[calc(100vh-2rem)] w-full max-w-xl overflow-y-auto"
      >
        <CardHeader>
          <CardTitle id="profile-settings-title">Profile settings</CardTitle>
          <p className="text-sm text-muted-foreground">Manage your account and security.</p>
        </CardHeader>
        <CardContent className="space-y-6">
          <section aria-labelledby="profile-details-title" className="space-y-3">
            <h4 id="profile-details-title" className="text-sm font-semibold">Account details</h4>
            <div className="space-y-1 text-sm">
              <p className="text-muted-foreground">Email</p>
              <p className="break-all">{email}</p>
              <p className="text-xs text-muted-foreground">
                {emailVerified ? "Email verified" : "Email not verified"}
              </p>
            </div>
          </section>

          <section aria-labelledby="password-title" className="space-y-3 border-t border-border pt-5">
            <h4 id="password-title" className="text-sm font-semibold">Change password</h4>
            <form className="space-y-3" onSubmit={(event) => void handleChangePassword(event)}>
              <Input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                placeholder="Current password"
                aria-label="Current password"
                required
              />
              <Input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder="New password (at least 8 characters)"
                aria-label="New password"
                minLength={8}
                required
              />
              {passwordError && <p role="alert" className="text-sm text-destructive">{passwordError}</p>}
              <Button type="submit" variant="outline" disabled={isBusy}>
                {isChangingPassword ? "Changing..." : "Update password"}
              </Button>
            </form>
          </section>

          <section aria-labelledby="delete-account-title" className="space-y-3 border-t border-border pt-5">
            <h4 id="delete-account-title" className="text-sm font-semibold text-destructive">Delete account</h4>
            <p className="text-sm text-muted-foreground">
              Permanently delete your account, projects, notes, and access credentials. This cannot be undone.
            </p>
            {!isDeleteConfirmationOpen ? (
              <Button
                type="button"
                variant="destructive"
                onClick={() => setIsDeleteConfirmationOpen(true)}
                disabled={isBusy}
              >
                Delete my account
              </Button>
            ) : (
              <form className="space-y-3" onSubmit={(event) => void handleDeleteAccount(event)}>
                <p className="text-sm">Enter your password and type DELETE to confirm.</p>
                <Input
                  type="password"
                  autoComplete="current-password"
                  value={deletePassword}
                  onChange={(event) => setDeletePassword(event.target.value)}
                  placeholder="Current password"
                  aria-label="Password to confirm account deletion"
                  required
                />
                <Input
                  value={deleteConfirmation}
                  onChange={(event) => setDeleteConfirmation(event.target.value)}
                  placeholder="Type DELETE"
                  aria-label="Type DELETE to confirm"
                  required
                />
                {deleteError && <p role="alert" className="text-sm text-destructive">{deleteError}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    variant="destructive"
                    disabled={isBusy || deleteConfirmation !== "DELETE"}
                  >
                    {isDeletingAccount ? "Deleting account..." : "Permanently delete account"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleCancelDelete}
                    disabled={isBusy}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </section>

          <div className="flex justify-end border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={isBusy}>
              Close
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
