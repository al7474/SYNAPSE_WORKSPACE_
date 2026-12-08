export class NoteImportInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoteImportInputError";
  }
}
