import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { NoteImportInputError } from "./note-import.errors.js";

const PLAIN_TEXT_EXTENSIONS = new Set([".txt", ".md", ".markdown"]);

function getFileExtension(fileName: string): string {
  const dotIndex = fileName.lastIndexOf(".");
  return dotIndex === -1 ? "" : fileName.slice(dotIndex).toLowerCase();
}

export async function extractDocumentText(fileName: string, content: Buffer): Promise<string> {
  const extension = getFileExtension(fileName);

  if (PLAIN_TEXT_EXTENSIONS.has(extension)) {
    return content.toString("utf8");
  }

  if (extension === ".pdf") {
    const document = await getDocumentProxy(new Uint8Array(content));
    const { text } = await extractText(document, { mergePages: true });
    return text;
  }

  if (extension === ".docx") {
    const { value } = await mammoth.extractRawText({ buffer: content });
    return value;
  }

  throw new NoteImportInputError(
    `Unsupported file type for ${fileName}. Use .txt, .md, .pdf or .docx.`
  );
}
