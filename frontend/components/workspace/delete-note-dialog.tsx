"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type DeleteNoteDialogProps = {
  open: boolean;
  isDeleting: boolean;
  noteTitle: string | null;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
};

export function DeleteNoteDialog({ open, isDeleting, noteTitle, onCancel, onConfirm }: DeleteNoteDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-background/80 p-4 backdrop-blur-sm">
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-note-title"
        className="z-10 max-h-[calc(100vh-2rem)] w-full max-w-md overflow-y-auto"
      >
        <CardHeader>
          <CardTitle id="delete-note-title">Delete this note?</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            {noteTitle
              ? `"${noteTitle}" will be permanently deleted. This action cannot be undone.`
              : "This note will be permanently deleted. This action cannot be undone."}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" onClick={onCancel} disabled={isDeleting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void onConfirm()} disabled={isDeleting}>
              {isDeleting ? "Deleting..." : "Delete note"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
