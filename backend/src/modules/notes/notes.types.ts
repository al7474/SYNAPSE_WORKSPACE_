import type { OwnerKind, OwnerMetadata } from "../auth/auth.types.js";

export type { OwnerKind, OwnerMetadata } from "../auth/auth.types.js";

export interface Note {
  id: string;
  boardId: string;
  title: string;
  content: string;
  sortOrder: number;
  embeddingPending: boolean;
  createdAt: string;
  updatedAt: string;
  semanticScore?: number | null;
  ownerId?: string;
}

export interface DeletedNoteEvent {
  id: string;
  boardId: string;
}

export type BoardPermission = "view" | "edit";

export interface Board {
  id: string;
  ownerId: string;
  ownerKind: OwnerKind;
  ownerUserId: string | null;
  ownerGuestSessionId: string | null;
  name: string;
  shareLinkActive: boolean;
  sharePermission: BoardPermission;
  createdAt: string;
  updatedAt: string;
}

export interface SharedBoardAccess {
  board: Board;
  permission: BoardPermission;
}

export interface BoardCollaborator {
  boardId: string;
  email: string;
  userId: string | null;
  permission: BoardPermission;
  createdAt: string;
  updatedAt: string;
}

export interface AccessIdentity {
  ownerId: string;
  userEmail?: string;
  ownerMetadata: OwnerMetadata;
}

export interface CreateNoteInput {
  ownerId: string;
  userEmail?: string;
  ownerMetadata: OwnerMetadata;
  boardId: string;
  shareToken?: string;
  title: string;
  content: string;
}

export interface UpdateNoteInput {
  ownerId: string;
  userEmail?: string;
  ownerMetadata: OwnerMetadata;
  boardId: string;
  shareToken?: string;
  id: string;
  title?: string;
  content?: string;
  /** The updatedAt value the client last saw; the update is rejected when the note changed since. */
  expectedUpdatedAt?: string | null;
}

export interface SemanticSearchInput {
  ownerId: string;
  userEmail?: string;
  ownerMetadata: OwnerMetadata;
  boardId: string;
  shareToken?: string;
  query: string;
  limit?: number;
  minSimilarity?: number;
}

export interface ListNotesInput {
  ownerId: string;
  userEmail?: string;
  ownerMetadata: OwnerMetadata;
  boardId: string;
  shareToken?: string;
}

export interface WorkspaceSearchInput extends AccessIdentity {
  /** Each query is embedded separately; notes keep the best score any query gave them. */
  queries: string[];
  /** Includes a board opened through a share link that is not in the owner's board list. */
  shareToken?: string;
  limit?: number;
  minSimilarity?: number;
}

export interface ProjectSearchResult {
  board: Board;
  score: number;
  nameMatched: boolean;
  relatedNoteCount: number;
  relatedNoteTitles: string[];
  goalCount: number;
  completedGoalCount: number;
}

export interface WorkspaceSearchResult {
  projects: ProjectSearchResult[];
  notes: Note[];
  /** False when the query embedding failed; projects are then matched by name only. */
  semanticSearchAvailable: boolean;
}

export interface ReorderNotesInput extends ListNotesInput {
  noteIds: string[];
}
