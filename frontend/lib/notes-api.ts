import { graphQLRequest } from "@/lib/graphql-client";
import type { Note } from "@/types/workspace";

type BoardNotesInput = {
  boardId: string;
  shareToken: string | null;
};

export async function listBoardNotes(input: BoardNotesInput): Promise<Note[]> {
  const data = await graphQLRequest<{ listNotes: Note[] }>(
    `
    query ListNotes($boardId: ID!, $shareToken: String) {
      listNotes(boardId: $boardId, shareToken: $shareToken) {
        id
        boardId
        title
        content
        sortOrder
        embeddingPending
        semanticScore
        createdAt
        updatedAt
      }
    }
    `,
    input
  );

  return data.listNotes;
}

export async function reorderBoardNotes(
  input: BoardNotesInput & { noteIds: string[] }
): Promise<Note[]> {
  const data = await graphQLRequest<{ reorderNotes: Note[] }>(
    `
    mutation ReorderNotes($boardId: ID!, $shareToken: String, $noteIds: [ID!]!) {
      reorderNotes(boardId: $boardId, shareToken: $shareToken, noteIds: $noteIds) {
        id
        boardId
        title
        content
        sortOrder
        embeddingPending
        createdAt
        updatedAt
      }
    }
    `,
    input
  );

  return data.reorderNotes;
}

export async function updateNote(input: BoardNotesInput & {
  noteId: string;
  title: string;
  content: string;
  /** The updatedAt the client last received; the server rejects the save with NOTE_CONFLICT when it changed. */
  expectedUpdatedAt: string | null;
}): Promise<Note> {
  const data = await graphQLRequest<{ updateNote: Note }>(
    `
    mutation UpdateNote($boardId: ID!, $shareToken: String, $id: ID!, $title: String, $content: String, $expectedUpdatedAt: String) {
      updateNote(boardId: $boardId, shareToken: $shareToken, id: $id, title: $title, content: $content, expectedUpdatedAt: $expectedUpdatedAt) {
        id
        boardId
        title
        content
        sortOrder
        embeddingPending
        createdAt
        updatedAt
      }
    }
    `,
    {
      boardId: input.boardId,
      shareToken: input.shareToken,
      id: input.noteId,
      title: input.title,
      content: input.content,
      expectedUpdatedAt: input.expectedUpdatedAt,
    }
  );

  return data.updateNote;
}

export async function searchBoardNotes(input: BoardNotesInput & {
  query: string;
  limit: number;
  minSimilarity: number;
}): Promise<Note[]> {
  const data = await graphQLRequest<{ semanticSearch: Note[] }>(
    `
    query SemanticSearch($boardId: ID!, $shareToken: String, $query: String!, $limit: Int, $minSimilarity: Float) {
      semanticSearch(boardId: $boardId, shareToken: $shareToken, query: $query, limit: $limit, minSimilarity: $minSimilarity) {
        id
        boardId
        title
        content
        sortOrder
        embeddingPending
        semanticScore
        createdAt
        updatedAt
      }
    }
    `,
    input
  );

  return data.semanticSearch;
}

export type SearchSummaryResult = {
  summary: string | null;
  sourceNotes: Note[];
};

export async function searchBoardSummary(input: BoardNotesInput & {
  query: string;
  limit: number;
}): Promise<SearchSummaryResult> {
  const data = await graphQLRequest<{ searchSummary: SearchSummaryResult }>(
    `
    query SearchSummary($boardId: ID!, $shareToken: String, $query: String!, $limit: Int) {
      searchSummary(boardId: $boardId, shareToken: $shareToken, query: $query, limit: $limit) {
        summary
        sourceNotes {
          id
          boardId
          title
          content
          sortOrder
          embeddingPending
          semanticScore
          createdAt
          updatedAt
        }
      }
    }
    `,
    input
  );

  return data.searchSummary;
}

export async function createBoardNote(
  input: BoardNotesInput & { title: string; content: string }
): Promise<Note> {
  const data = await graphQLRequest<{ createNote: Note }>(
    `
    mutation CreateNote($boardId: ID!, $shareToken: String, $title: String!, $content: String!) {
      createNote(boardId: $boardId, shareToken: $shareToken, title: $title, content: $content) {
        id
        boardId
        title
        content
        sortOrder
        embeddingPending
        createdAt
        updatedAt
      }
    }
    `,
    input
  );

  return data.createNote;
}

export type NoteImportStatus = "ANALYZED" | "RAW_TEXT_SAVED";

export type NoteImportSource = { text: string } | { fileName: string; fileBase64: string };

export type NoteImportResult = {
  note: Note;
  status: NoteImportStatus;
};

export async function importBoardNoteFromSource(
  input: BoardNotesInput & { source: NoteImportSource }
): Promise<NoteImportResult> {
  const data = await graphQLRequest<{ importNoteFromSource: NoteImportResult }>(
    `
    mutation ImportNoteFromSource($boardId: ID!, $shareToken: String, $source: NoteImportSourceInput!) {
      importNoteFromSource(boardId: $boardId, shareToken: $shareToken, source: $source) {
        status
        note {
          id
          boardId
          title
          content
          sortOrder
          embeddingPending
          createdAt
          updatedAt
        }
      }
    }
    `,
    input
  );

  return data.importNoteFromSource;
}

export async function deleteBoardNote(
  input: BoardNotesInput & { noteId: string }
): Promise<boolean> {
  const data = await graphQLRequest<{ deleteNote: boolean }>(
    `
    mutation DeleteNote($boardId: ID!, $shareToken: String, $id: ID!) {
      deleteNote(boardId: $boardId, shareToken: $shareToken, id: $id)
    }
    `,
    {
      boardId: input.boardId,
      shareToken: input.shareToken,
      id: input.noteId,
    }
  );

  return data.deleteNote;
}
