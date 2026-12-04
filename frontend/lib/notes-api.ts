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
}): Promise<Note> {
  const data = await graphQLRequest<{ updateNote: Note }>(
    `
    mutation UpdateNote($boardId: ID!, $shareToken: String, $id: ID!, $title: String, $content: String) {
      updateNote(boardId: $boardId, shareToken: $shareToken, id: $id, title: $title, content: $content) {
        id
        boardId
        title
        content
        sortOrder
        embeddingPending
      }
    }
    `,
    {
      boardId: input.boardId,
      shareToken: input.shareToken,
      id: input.noteId,
      title: input.title,
      content: input.content,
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
      }
    }
    `,
    input
  );

  return data.semanticSearch;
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
      }
    }
    `,
    input
  );

  return data.createNote;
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
