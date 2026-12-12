import type { NotesService } from "./notes.service.js";
import type {
  Board,
  Note,
  ProjectSearchResult,
  WorkspaceSearchInput,
  WorkspaceSearchResult,
} from "./notes.types.js";

export const WORKSPACE_SEARCH_MIN_QUERY_LENGTH = 3;
const DEFAULT_NOTE_LIMIT = 12;
const MAX_NOTE_LIMIT = 20;
const RELATED_NOTE_POOL = 40;
// Calibrated for the default OpenRouter embedding model: relevant notes score about 0.3+, unrelated ones stay below 0.15.
const DEFAULT_MIN_SIMILARITY = 0.25;
const MAX_PROJECTS = 8;
const RELATED_TITLE_PREVIEW = 3;
const EXTRA_NOTE_BONUS = 0.03;
const MAX_EXTRA_NOTE_BONUS = 0.09;

type WorkspaceSearchDependencies = Pick<
  NotesService,
  | "accessSharedBoard"
  | "assertOperationAllowed"
  | "listBoards"
  | "searchNotesInAuthorizedBoards"
  | "summarizeBoardGoals"
>;

export type RankedProject = Omit<ProjectSearchResult, "goalCount" | "completedGoalCount">;

export function normalizeSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Scores how well a project name matches the query: 0 means no match, 1 means identical. */
export function scoreProjectName(name: string, query: string): number {
  const normalizedName = normalizeSearchText(name);
  const normalizedQuery = normalizeSearchText(query);

  if (!normalizedName || !normalizedQuery) {
    return 0;
  }

  if (normalizedName === normalizedQuery) {
    return 1;
  }

  if (normalizedName.includes(normalizedQuery)) {
    return 0.9;
  }

  const nameTokens = normalizedName.split(" ");
  const queryTokens = normalizedQuery.split(" ").filter((token) => token.length >= 2);

  if (queryTokens.length === 0) {
    return 0;
  }

  const matchedTokenCount = queryTokens.filter((queryToken) =>
    nameTokens.some((nameToken) => nameToken.startsWith(queryToken))
  ).length;

  return matchedTokenCount === 0 ? 0 : 0.5 + 0.3 * (matchedTokenCount / queryTokens.length);
}

/**
 * Ranks projects by the stronger of two signals: a project name match against any query, or the
 * best related note similarity plus a small bonus for each additional related note in that project.
 */
export function rankProjects(boards: Board[], queries: string[], relatedNotes: Note[]): RankedProject[] {
  const notesByBoard = new Map<string, Note[]>();

  for (const note of relatedNotes) {
    notesByBoard.set(note.boardId, [...(notesByBoard.get(note.boardId) ?? []), note]);
  }

  return boards
    .map((board): RankedProject | null => {
      const nameScore = Math.max(0, ...queries.map((query) => scoreProjectName(board.name, query)));
      const boardNotes = notesByBoard.get(board.id) ?? [];

      if (nameScore === 0 && boardNotes.length === 0) {
        return null;
      }

      const bestNoteScore = Math.max(0, ...boardNotes.map((note) => note.semanticScore ?? 0));
      const noteScore =
        boardNotes.length === 0
          ? 0
          : Math.min(1, bestNoteScore + Math.min((boardNotes.length - 1) * EXTRA_NOTE_BONUS, MAX_EXTRA_NOTE_BONUS));

      return {
        board,
        score: Math.max(nameScore, noteScore),
        nameMatched: nameScore > 0,
        relatedNoteCount: boardNotes.length,
        relatedNoteTitles: boardNotes
          .slice(0, RELATED_TITLE_PREVIEW)
          .map((note) => note.title.trim() || "Untitled"),
      };
    })
    .filter((project): project is RankedProject => project !== null)
    .sort((left, right) => right.score - left.score || left.board.name.localeCompare(right.board.name))
    .slice(0, MAX_PROJECTS);
}

/** Keeps each note once, with the best similarity any query gave it, ordered by that similarity. */
export function mergeNotesByBestScore(noteGroups: Note[][]): Note[] {
  const bestById = new Map<string, Note>();

  for (const note of noteGroups.flat()) {
    const existing = bestById.get(note.id);

    if (!existing || (note.semanticScore ?? 0) > (existing.semanticScore ?? 0)) {
      bestById.set(note.id, note);
    }
  }

  return [...bestById.values()].sort((left, right) => (right.semanticScore ?? 0) - (left.semanticScore ?? 0));
}

export class WorkspaceSearchService {
  constructor(private readonly notesService: WorkspaceSearchDependencies) {}

  /** Runs several queries over one authorized board scope, as a single rate-limited search. */
  async searchMany(input: WorkspaceSearchInput): Promise<WorkspaceSearchResult> {
    const queries = input.queries;

    if (queries.length === 0) {
      return { projects: [], notes: [], semanticSearchAvailable: true };
    }

    await this.notesService.assertOperationAllowed("semanticSearch", input.ownerId);

    const boards = await this.listSearchableBoards(input);
    const boardIds = boards.map((board) => board.id);
    const noteLimit = Math.max(1, Math.min(input.limit ?? DEFAULT_NOTE_LIMIT, MAX_NOTE_LIMIT));
    const minSimilarity = Math.max(0, Math.min(input.minSimilarity ?? DEFAULT_MIN_SIMILARITY, 1));
    const noteGroups = await Promise.all(
      queries.map((query) =>
        this.notesService.searchNotesInAuthorizedBoards(
          boardIds,
          query,
          Math.max(noteLimit, RELATED_NOTE_POOL),
          minSimilarity
        )
      )
    );
    const availableGroups = noteGroups.filter((group): group is Note[] => group !== null);
    const relatedNotes = mergeNotesByBestScore(availableGroups);
    const rankedProjects = rankProjects(boards, queries, relatedNotes);
    const goalProgress = await this.notesService.summarizeBoardGoals(
      rankedProjects.map((project) => project.board.id)
    );

    return {
      projects: rankedProjects.map((project) => ({
        ...project,
        goalCount: goalProgress.get(project.board.id)?.goalCount ?? 0,
        completedGoalCount: goalProgress.get(project.board.id)?.completedGoalCount ?? 0,
      })),
      notes: relatedNotes.slice(0, noteLimit),
      semanticSearchAvailable: availableGroups.length > 0,
    };
  }

  private async listSearchableBoards(input: WorkspaceSearchInput): Promise<Board[]> {
    const boards = await this.notesService.listBoards(input.ownerId, input.userEmail, input.ownerMetadata);

    if (!input.shareToken) {
      return boards;
    }

    try {
      const { board } = await this.notesService.accessSharedBoard(
        input.ownerId,
        input.userEmail,
        input.shareToken,
        input.ownerMetadata
      );

      return boards.some((existing) => existing.id === board.id) ? boards : [...boards, board];
    } catch {
      // An invalid or revoked share link only removes that board from the search scope.
      return boards;
    }
  }
}
