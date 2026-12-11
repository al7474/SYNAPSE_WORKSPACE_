export const NOTE_TITLE_MAX_CHARACTERS = 500;
export const NOTE_CONTENT_MAX_CHARACTERS = 120_000;
export const NOTE_SEARCH_QUERY_MAX_CHARACTERS = 1_000;
export const EMBEDDING_INPUT_MAX_CHARACTERS = 8_000;

export class NoteInputError extends Error {}

export class NoteRateLimitError extends Error {
  constructor(public readonly retryAfterSeconds: number) {
    super("Too many requests for this operation. Please try again later.");
  }
}

export class NoteConflictError extends Error {
  constructor() {
    super("This note was changed by someone else. Reload it before saving again.");
  }
}

export function assertNoteTitle(title: string): void {
  if (title.length > NOTE_TITLE_MAX_CHARACTERS) {
    throw new NoteInputError(`The title must be at most ${NOTE_TITLE_MAX_CHARACTERS} characters.`);
  }
}

export function assertNoteContent(content: string): void {
  if (content.length > NOTE_CONTENT_MAX_CHARACTERS) {
    throw new NoteInputError(`The content must be at most ${NOTE_CONTENT_MAX_CHARACTERS} characters.`);
  }
}

export function assertSearchQuery(query: string): void {
  if (query.length > NOTE_SEARCH_QUERY_MAX_CHARACTERS) {
    throw new NoteInputError(`The search query must be at most ${NOTE_SEARCH_QUERY_MAX_CHARACTERS} characters.`);
  }
}

export function parseExpectedUpdatedAt(value: string): Date {
  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    throw new NoteInputError("expectedUpdatedAt must be a valid timestamp.");
  }

  return parsed;
}
