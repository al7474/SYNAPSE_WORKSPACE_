import type { NotesService } from "../notes/notes.service.js";
import type { CreateNoteInput, Note } from "../notes/notes.types.js";
import { logger } from "../../observability/logger.js";
import { extractDocumentText } from "./document-text-extractor.js";
import { NoteImportInputError } from "./note-import.errors.js";
import { buildNoteMarkdown, type NoteAnalysis, type NoteAnalysisService } from "./note-analysis.js";

export const MAX_IMPORT_TEXT_CHARS = 120_000;
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;
const MAX_FALLBACK_TITLE_LENGTH = 200;
const FALLBACK_TITLE = "Imported note";

export type NoteImportSourceInput = {
  text?: string | null;
  fileName?: string | null;
  fileBase64?: string | null;
};

export type NoteImportSource =
  | { kind: "text"; text: string }
  | { kind: "file"; fileName: string; content: Buffer };

export type NoteImportStatus = "ANALYZED" | "RAW_TEXT_SAVED";

export type NoteImportResult = {
  note: Note;
  status: NoteImportStatus;
};

export type NoteImportIdentity = Omit<CreateNoteInput, "title" | "content">;

export function parseNoteImportSource(input: NoteImportSourceInput): NoteImportSource {
  const hasText = input.text != null;
  const hasFile = input.fileBase64 != null;

  if (hasText === hasFile) {
    throw new NoteImportInputError("Provide either pasted text or a file, not both.");
  }

  if (input.text != null) {
    if (input.text.trim().length === 0) {
      throw new NoteImportInputError("The pasted text is empty.");
    }

    if (input.text.length > MAX_IMPORT_TEXT_CHARS) {
      throw new NoteImportInputError(`The text exceeds ${MAX_IMPORT_TEXT_CHARS} characters.`);
    }

    return { kind: "text", text: input.text };
  }

  const fileName = input.fileName?.trim() ?? "";
  const fileBase64 = input.fileBase64 ?? "";

  if (fileName.length === 0) {
    throw new NoteImportInputError("A file name is required.");
  }

  if (fileBase64.length > Math.ceil(MAX_IMPORT_FILE_BYTES / 3) * 4) {
    throw new NoteImportInputError("The file exceeds 5 MB.");
  }

  if (!BASE64_PATTERN.test(fileBase64)) {
    throw new NoteImportInputError("The file encoding is invalid.");
  }

  const content = Buffer.from(fileBase64, "base64");

  if (content.byteLength === 0) {
    throw new NoteImportInputError("The file is empty.");
  }

  return { kind: "file", fileName, content };
}

function buildFallbackTitle(documentText: string): string {
  const firstLine = documentText.split(/\r?\n/).find((line) => line.trim().length > 0);

  return firstLine?.trim().slice(0, MAX_FALLBACK_TITLE_LENGTH) || FALLBACK_TITLE;
}

export class NoteImportService {
  constructor(
    private readonly notesService: NotesService,
    private readonly analysisService: NoteAnalysisService
  ) {}

  async importNote(
    identity: NoteImportIdentity,
    source: NoteImportSource
  ): Promise<NoteImportResult> {
    await this.notesService.assertBoardAccess(
      identity.ownerId,
      identity.userEmail,
      identity.boardId,
      identity.shareToken,
      true,
      identity.ownerMetadata
    );

    const documentText =
      source.kind === "text"
        ? source.text
        : await extractDocumentText(source.fileName, source.content);

    if (documentText.trim().length === 0) {
      throw new NoteImportInputError("The document has no readable text.");
    }

    if (documentText.length > MAX_IMPORT_TEXT_CHARS) {
      throw new NoteImportInputError(
        `The document exceeds ${MAX_IMPORT_TEXT_CHARS} characters of text.`
      );
    }

    const analysis = await this.tryAnalyzeDocument(documentText);

    if (analysis) {
      const note = await this.notesService.createNote({
        ...identity,
        title: analysis.title,
        content: buildNoteMarkdown(analysis),
      });

      return { note, status: "ANALYZED" };
    }

    const note = await this.notesService.createNote({
      ...identity,
      title: buildFallbackTitle(documentText),
      content: documentText,
    });

    return { note, status: "RAW_TEXT_SAVED" };
  }

  private async tryAnalyzeDocument(documentText: string): Promise<NoteAnalysis | null> {
    try {
      return await this.analysisService.analyzeDocument(documentText);
    } catch (error) {
      logger.warn("note_import.analysis_failed", { error });
      return null;
    }
  }
}
