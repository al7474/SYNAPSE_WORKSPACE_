"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { NoteImportSource } from "@/lib/notes-api";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ACCEPTED_FILE_TYPES = ".txt,.md,.markdown,.pdf,.docx";

type NoteImportDialogProps = {
  isImporting: boolean;
  onClose: () => void;
  onSubmit: (source: NoteImportSource) => Promise<boolean>;
};

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }

  return btoa(binary);
}

export function NoteImportDialog({ isImporting, onClose, onSubmit }: NoteImportDialogProps) {
  const [pastedText, setPastedText] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const buildSource = async (): Promise<NoteImportSource | null> => {
    const hasText = pastedText.trim().length > 0;

    if (hasText && selectedFile) {
      setValidationError("Use either pasted text or a file, not both.");
      return null;
    }

    if (selectedFile) {
      if (selectedFile.size > MAX_FILE_BYTES) {
        setValidationError("The file exceeds 5 MB.");
        return null;
      }

      return {
        fileName: selectedFile.name,
        fileBase64: arrayBufferToBase64(await selectedFile.arrayBuffer()),
      };
    }

    if (hasText) {
      return { text: pastedText };
    }

    setValidationError("Paste some text or choose a file.");
    return null;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (isImporting) {
      return;
    }

    setValidationError(null);
    const source = await buildSource();

    if (source && (await onSubmit(source))) {
      onClose();
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setSelectedFile(event.target.files?.[0] ?? null);
    setValidationError(null);
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-background/80 p-4 backdrop-blur-sm">
      <Card className="max-h-[calc(100vh-2rem)] w-full max-w-lg overflow-y-auto">
        <CardHeader>
          <CardTitle>Create note from document</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <p className="text-sm text-muted-foreground">
              AI reads the content and creates a note with a title, goals as sections, and subtasks as checklist items.
            </p>

            <Textarea
              aria-label="Pasted text"
              placeholder="Paste meeting notes, a plan or any text..."
              value={pastedText}
              onChange={(event) => {
                setPastedText(event.target.value);
                setValidationError(null);
              }}
              disabled={isImporting}
              rows={8}
            />

            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">Or upload a file (.txt, .md, .pdf, .docx, up to 5 MB)</p>
              <Input
                aria-label="Document file"
                type="file"
                accept={ACCEPTED_FILE_TYPES}
                onChange={handleFileChange}
                disabled={isImporting}
              />
            </div>

            {validationError && (
              <p role="alert" className="text-sm text-destructive">
                {validationError}
              </p>
            )}

            {isImporting && (
              <p role="status" className="text-sm text-muted-foreground">
                Analyzing document with AI...
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" type="button" onClick={onClose} disabled={isImporting}>
                Cancel
              </Button>
              <Button type="submit" disabled={isImporting}>
                {isImporting ? "Analyzing..." : "Create with AI"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
