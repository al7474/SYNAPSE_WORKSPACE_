import { Prisma, PrismaClient, type Note as PrismaNote } from "@prisma/client";
import type { OwnerMetadata } from "../auth/auth.types.js";
import { OpenRouterEmbeddingsService } from "../embeddings/openrouter-embeddings.service.js";
import { logger } from "../../observability/logger.js";
import type {
  Board,
  BoardCollaborator,
  BoardPermission,
  CreateNoteInput,
  DeletedNoteEvent,
  ListNotesInput,
  Note,
  ReorderNotesInput,
  SemanticSearchInput,
  SharedBoardAccess,
  UpdateNoteInput,
} from "./notes.types.js";
import { BoardsService } from "./boards.service.js";
import { isGoalComplete } from "./goal-progress.js";
import { parseId, requireBoardAccess } from "./board-access.js";
import {
  assertNoteContent,
  assertNoteTitle,
  assertSearchQuery,
  EMBEDDING_INPUT_MAX_CHARACTERS,
  NoteConflictError,
  parseExpectedUpdatedAt,
} from "./notes.validation.js";
import type { NoteOperationLimiter, ProtectedNoteOperation } from "./note-operation-limiter.js";

type NoteRow = {
  id: bigint;
  board_id: bigint;
  title: string;
  content: string;
  embedding_pending: boolean;
  sort_order: number;
  created_at: Date;
  updated_at: Date;
  owner_id: string;
  semantic_score?: number | string | null;
};

type PrismaNoteRow = Pick<
  PrismaNote,
  | "id"
  | "boardId"
  | "title"
  | "content"
  | "sortOrder"
  | "embeddingPending"
  | "createdAt"
  | "updatedAt"
  | "ownerId"
>;

/** Caps the embedded text so long notes stay within the embedding model's input limit. */
function toEmbeddingText(title: string, content: string): string {
  return Array.from(`${title}\n\n${content}`)
    .slice(0, EMBEDDING_INPUT_MAX_CHARACTERS)
    .join("");
}

export class NotesService {
  private readonly boards: BoardsService;

  constructor(
    private readonly db: PrismaClient,
    private readonly embeddingsService: OpenRouterEmbeddingsService,
    private readonly operationLimiter?: NoteOperationLimiter
  ) {
    this.boards = new BoardsService(db);
  }

  async assertOperationAllowed(operation: ProtectedNoteOperation, ownerKey: string): Promise<void> {
    await this.operationLimiter?.assertAllowed(operation, ownerKey);
  }

  listBoards(
    ownerId: string,
    userEmail: string | undefined,
    ownerMetadata: OwnerMetadata
  ): Promise<Board[]> {
    return this.boards.listBoards(ownerId, userEmail, ownerMetadata);
  }

  listBoardCollaborators(
    ownerId: string,
    boardId: string,
    ownerMetadata: OwnerMetadata
  ): Promise<BoardCollaborator[]> {
    return this.boards.listBoardCollaborators(ownerId, boardId, ownerMetadata);
  }

  setBoardCollaborator(
    ownerId: string,
    boardId: string,
    email: string,
    permission: BoardPermission,
    ownerMetadata: OwnerMetadata
  ): Promise<BoardCollaborator> {
    return this.boards.setBoardCollaborator(ownerId, boardId, email, permission, ownerMetadata);
  }

  removeBoardCollaborator(
    ownerId: string,
    boardId: string,
    email: string,
    ownerMetadata: OwnerMetadata
  ): Promise<boolean> {
    return this.boards.removeBoardCollaborator(ownerId, boardId, email, ownerMetadata);
  }

  createBoard(ownerId: string, name: string, ownerMetadata: OwnerMetadata): Promise<Board> {
    return this.boards.createBoard(ownerId, name, ownerMetadata);
  }

  updateBoard(
    ownerId: string,
    boardId: string,
    name: string,
    ownerMetadata: OwnerMetadata
  ): Promise<Board> {
    return this.boards.updateBoard(ownerId, boardId, name, ownerMetadata);
  }

  deleteBoard(ownerId: string, boardId: string, ownerMetadata: OwnerMetadata): Promise<boolean> {
    return this.boards.deleteBoard(ownerId, boardId, ownerMetadata);
  }

  createShareLink(
    ownerId: string,
    boardId: string,
    permission: BoardPermission,
    ownerMetadata: OwnerMetadata
  ): Promise<string> {
    return this.boards.createShareLink(ownerId, boardId, permission, ownerMetadata);
  }

  revokeShareLink(ownerId: string, boardId: string, ownerMetadata: OwnerMetadata): Promise<boolean> {
    return this.boards.revokeShareLink(ownerId, boardId, ownerMetadata);
  }

  accessSharedBoard(
    ownerId: string,
    userEmail: string | undefined,
    token: string,
    ownerMetadata: OwnerMetadata
  ): Promise<SharedBoardAccess> {
    return this.boards.accessSharedBoard(ownerId, userEmail, token, ownerMetadata);
  }

  assertBoardAccess(
    ownerId: string,
    userEmail: string | undefined,
    boardId: string,
    shareToken: string | undefined,
    requireEdit: boolean,
    ownerMetadata: OwnerMetadata
  ): Promise<void> {
    return this.boards.assertBoardAccess(
      ownerId,
      userEmail,
      boardId,
      shareToken,
      requireEdit,
      ownerMetadata
    );
  }

  resolveShareTokenHash(boardId: string, shareToken: string): Promise<string> {
    return this.boards.resolveShareTokenHash(boardId, shareToken);
  }

  assertShareLinkActive(boardId: string, shareTokenHash: string): Promise<void> {
    return this.boards.assertShareLinkActive(boardId, shareTokenHash);
  }

  private toPgvectorLiteral(vector: number[]): string {
    return `[${vector.join(",")}]`;
  }

  private reindexCandidatesWhere(): Prisma.NoteWhereInput {
    return {
      OR: [
        { embeddingPending: true },
        { embeddingModel: null },
        { embeddingModel: { not: this.embeddingsService.model } },
      ],
    };
  }

  private async buildEmbedding(embeddingText: string): Promise<{ vectorLiteral: string | null; pending: boolean }> {
    try {
      const embedding = await this.embeddingsService.generateEmbedding(embeddingText);
      return { vectorLiteral: this.toPgvectorLiteral(embedding), pending: false };
    } catch (error) {
      logger.warn("embeddings.generation_failed", { error });
      return { vectorLiteral: null, pending: true };
    }
  }

  async createNote(input: CreateNoteInput): Promise<Note> {
    const access = await requireBoardAccess(
      this.db,
      input.ownerId,
      input.userEmail,
      input.boardId,
      input.shareToken ?? null,
      true,
      input.ownerMetadata
    );
    await this.assertOperationAllowed("createNote", input.ownerId);
    assertNoteTitle(input.title);
    assertNoteContent(input.content);
    const boardId = parseId(input.boardId, "Board");

    const row = await this.db.$transaction(async (transaction) => {
      // New notes go first by taking the lowest order value, so existing notes are not renumbered.
      const lowest = await transaction.note.aggregate({
        where: { boardId },
        _min: { sortOrder: true },
      });

      return transaction.note.create({
        data: {
          ownerId: access.board.ownerId,
          ownerKind: access.board.ownerKind,
          ownerUserId: access.board.ownerUserId
            ? BigInt(access.board.ownerUserId)
            : null,
          ownerGuestSessionId: access.board.ownerGuestSessionId
            ? BigInt(access.board.ownerGuestSessionId)
            : null,
          boardId,
          title: input.title,
          content: input.content,
          sortOrder: lowest._min.sortOrder === null ? 0 : lowest._min.sortOrder - 1,
          embeddingPending: true,
        },
      });
    });

    this.refreshEmbeddingInBackground(row.id, boardId, input.title, input.content);
    return this.toNote(row);
  }

  async updateNote(input: UpdateNoteInput): Promise<Note> {
    await requireBoardAccess(
      this.db,
      input.ownerId,
      input.userEmail,
      input.boardId,
      input.shareToken ?? null,
      true,
      input.ownerMetadata
    );
    const noteId = parseId(input.id, "Note");
    const boardId = parseId(input.boardId, "Board");
    const current = await this.db.note.findFirst({
      where: { id: noteId, boardId },
      select: { title: true, content: true },
    });

    if (!current) {
      throw new Error("Note not found");
    }

    const nextTitle = input.title ?? current.title;
    const nextContent = input.content ?? current.content;
    await this.assertOperationAllowed("updateNote", input.ownerId);
    assertNoteTitle(nextTitle);
    assertNoteContent(nextContent);
    const embeddingInputChanged = nextTitle !== current.title || nextContent !== current.content;
    const expectedUpdatedAt = input.expectedUpdatedAt
      ? parseExpectedUpdatedAt(input.expectedUpdatedAt)
      : null;

    // The version check and the write happen in one statement, so concurrent saves cannot interleave.
    const updateResult = await this.db.note.updateMany({
      where: {
        id: noteId,
        boardId,
        ...(expectedUpdatedAt ? { updatedAt: expectedUpdatedAt } : {}),
      },
      data: {
        title: nextTitle,
        content: nextContent,
        ...(embeddingInputChanged ? { embeddingPending: true } : {}),
        updatedAt: new Date(),
      },
    });

    if (updateResult.count === 0) {
      if (expectedUpdatedAt) {
        throw new NoteConflictError();
      }

      throw new Error("Note not found");
    }

    // The previous vector stays searchable until a regeneration succeeds, so the write never waits on the embedding API.
    if (embeddingInputChanged) {
      this.refreshEmbeddingInBackground(noteId, boardId, nextTitle, nextContent);
    }

    const row = await this.db.note.findUniqueOrThrow({ where: { id: noteId } });
    return this.toNote(row);
  }

  private refreshEmbeddingInBackground(
    noteId: bigint,
    boardId: bigint,
    title: string,
    content: string
  ): void {
    void this.buildEmbedding(toEmbeddingText(title, content))
      .then((embedding) => {
        if (!embedding.vectorLiteral) {
          return null;
        }

        return this.updateReindexedEmbedding(noteId, boardId, title, content, embedding.vectorLiteral);
      })
      .catch((error: unknown) => {
        logger.warn("embeddings.background_refresh_failed", { error, noteId: String(noteId) });
      });
  }

  /**
   * Loads a note for realtime fan-out. Callers only publish notes whose change they already authorized,
   * so this lookup intentionally skips access checks.
   */
  async findNoteForEvent(noteId: string): Promise<Note | null> {
    const row = await this.db.note.findUnique({
      where: { id: parseId(noteId, "Note") },
    });

    return row ? this.toNote(row) : null;
  }

  async listNotes(input: ListNotesInput): Promise<Note[]> {
    await requireBoardAccess(
      this.db,
      input.ownerId,
      input.userEmail,
      input.boardId,
      input.shareToken ?? null,
      false,
      input.ownerMetadata
    );

    const rows = await this.db.note.findMany({
      where: { boardId: parseId(input.boardId, "Board") },
      orderBy: [{ sortOrder: "asc" }, { updatedAt: "desc" }, { id: "desc" }],
    });

    return rows.map((row) => this.toNote(row));
  }

  async reorderNotes(input: ReorderNotesInput): Promise<Note[]> {
    await requireBoardAccess(
      this.db,
      input.ownerId,
      input.userEmail,
      input.boardId,
      input.shareToken ?? null,
      true,
      input.ownerMetadata
    );

    const boardId = parseId(input.boardId, "Board");
    const noteIds = input.noteIds.map((noteId) => parseId(noteId, "Note"));
    const orderedIdSet = new Set(noteIds);

    if (orderedIdSet.size !== noteIds.length) {
      throw new Error("Note order cannot contain duplicate notes");
    }

    return this.db.$transaction(async (transaction) => {
      const boardNotes = await transaction.note.findMany({
        where: { boardId },
        select: { id: true },
      });

      if (
        boardNotes.length !== noteIds.length ||
        boardNotes.some((note) => !orderedIdSet.has(note.id))
      ) {
        throw new Error("Note order must include every note on the board");
      }

      if (noteIds.length > 0) {
        const orderedValues = noteIds.map(
          (noteId, sortOrder) => Prisma.sql`(${noteId}, ${sortOrder})`
        );

        await transaction.$executeRaw(Prisma.sql`
          UPDATE "notes" AS note
          SET "sort_order" = ordered.sort_order
          FROM (VALUES ${Prisma.join(orderedValues)}) AS ordered(id, sort_order)
          WHERE note.id = ordered.id
            AND note.board_id = ${boardId}
        `);
      }

      const rows = await transaction.note.findMany({
        where: { boardId },
        orderBy: [{ sortOrder: "asc" }, { updatedAt: "desc" }, { id: "desc" }],
      });

      return rows.map((row) => this.toNote(row));
    });
  }

  async semanticSearch(input: SemanticSearchInput): Promise<Note[]> {
    await requireBoardAccess(
      this.db,
      input.ownerId,
      input.userEmail,
      input.boardId,
      input.shareToken ?? null,
      false,
      input.ownerMetadata
    );

    await this.assertOperationAllowed("semanticSearch", input.ownerId);
    assertSearchQuery(input.query);
    const limit = Math.max(1, Math.min(input.limit ?? 5, 20));
    const minSimilarity = Math.max(0, Math.min(input.minSimilarity ?? 0.55, 1));
    const embedding = await this.embeddingsService.generateEmbedding(input.query);

    return this.querySimilarNotes(
      [parseId(input.boardId, "Board")],
      this.toPgvectorLiteral(embedding),
      limit,
      minSimilarity
    );
  }

  /**
   * Ranks notes across several boards by semantic similarity. Callers must authorize every
   * board id beforehand. Returns null when the query embedding cannot be generated so callers
   * can degrade gracefully instead of failing the whole search.
   */
  async searchNotesInAuthorizedBoards(
    boardIds: string[],
    query: string,
    limit: number,
    minSimilarity: number
  ): Promise<Note[] | null> {
    if (boardIds.length === 0) {
      return [];
    }

    let embedding: number[];

    try {
      embedding = await this.embeddingsService.generateEmbedding(query);
    } catch (error) {
      logger.warn("search.query_embedding_failed", { error });
      return null;
    }

    return this.querySimilarNotes(
      boardIds.map((boardId) => parseId(boardId, "Board")),
      this.toPgvectorLiteral(embedding),
      limit,
      minSimilarity
    );
  }

  /** Counts goals (notes) and completed goals per board; callers must authorize the board ids. */
  async summarizeBoardGoals(
    boardIds: string[]
  ): Promise<Map<string, { goalCount: number; completedGoalCount: number }>> {
    const progress = new Map<string, { goalCount: number; completedGoalCount: number }>(
      boardIds.map((boardId) => [boardId, { goalCount: 0, completedGoalCount: 0 }])
    );

    if (boardIds.length === 0) {
      return progress;
    }

    const notes = await this.db.note.findMany({
      where: { boardId: { in: boardIds.map((boardId) => parseId(boardId, "Board")) } },
      select: { boardId: true, content: true },
    });

    for (const note of notes) {
      const boardProgress = progress.get(note.boardId.toString());

      if (!boardProgress) {
        continue;
      }

      boardProgress.goalCount += 1;

      if (isGoalComplete(note.content)) {
        boardProgress.completedGoalCount += 1;
      }
    }

    return progress;
  }

  private async querySimilarNotes(
    boardIds: bigint[],
    vectorLiteral: string,
    limit: number,
    minSimilarity: number
  ): Promise<Note[]> {
    // HNSW scans return fewer rows once the board filter is applied; relaxed ordering keeps scanning until the limit is met.
    const [, rows] = await this.db.$transaction([
      this.db.$executeRaw`SELECT set_config('hnsw.iterative_scan', 'relaxed_order', true)`,
      this.db.$queryRaw<NoteRow[]>(Prisma.sql`
      SELECT
        "id",
        "title",
        "content",
        "embedding_pending",
        "sort_order",
        "created_at",
        "updated_at",
        "board_id",
        "owner_id",
        (1 - ("embedding" <=> ${vectorLiteral}::vector)) AS "semantic_score"
      FROM "notes"
      WHERE "board_id" IN (${Prisma.join(boardIds)})
        AND "embedding" IS NOT NULL
        AND (1 - ("embedding" <=> ${vectorLiteral}::vector)) >= ${minSimilarity}
      ORDER BY "embedding" <=> ${vectorLiteral}::vector ASC
      LIMIT ${limit}
    `),
    ]);

    return rows.map((row) => this.toNote(row));
  }

  async deleteNote(
    ownerId: string,
    userEmail: string | undefined,
    boardId: string,
    shareToken: string | undefined,
    id: string,
    ownerMetadata: OwnerMetadata
  ): Promise<boolean> {
    return Boolean(
      await this.deleteNoteWithMetadata(
        ownerId,
        userEmail,
        boardId,
        shareToken,
        id,
        ownerMetadata
      )
    );
  }

  async deleteNoteWithMetadata(
    ownerId: string,
    userEmail: string | undefined,
    boardId: string,
    shareToken: string | undefined,
    id: string,
    ownerMetadata: OwnerMetadata
  ): Promise<DeletedNoteEvent | null> {
    await requireBoardAccess(
      this.db,
      ownerId,
      userEmail,
      boardId,
      shareToken ?? null,
      true,
      ownerMetadata
    );
    const noteId = parseId(id, "Note");
    const boardValue = parseId(boardId, "Board");

    return this.db.$transaction(async (transaction) => {
      const note = await transaction.note.findFirst({
        where: { id: noteId, boardId: boardValue },
        select: { id: true, boardId: true },
      });

      if (!note) {
        return null;
      }

      const result = await transaction.note.deleteMany({
        where: { id: note.id, boardId: note.boardId },
      });

      return result.count > 0
        ? { id: String(note.id), boardId: String(note.boardId) }
        : null;
    });
  }

  async reindexPendingEmbeddingsForBoard(
    ownerId: string,
    userEmail: string | undefined,
    boardId: string,
    shareToken: string | undefined,
    limit: number,
    ownerMetadata: OwnerMetadata
  ): Promise<Note[]> {
    await requireBoardAccess(
      this.db,
      ownerId,
      userEmail,
      boardId,
      shareToken ?? null,
      true,
      ownerMetadata
    );

    const safeLimit = Math.max(1, Math.min(limit, 100));
    const boardValue = parseId(boardId, "Board");
    const pending = await this.db.note.findMany({
      where: { boardId: boardValue, ...this.reindexCandidatesWhere() },
      orderBy: { updatedAt: "asc" },
      take: safeLimit,
      select: { id: true, title: true, content: true },
    });
    const updatedNotes: Note[] = [];

    for (const row of pending) {
      const embedding = await this.buildEmbedding(toEmbeddingText(row.title, row.content));

      if (!embedding.vectorLiteral || embedding.pending) {
        continue;
      }

      const updated = await this.updateReindexedEmbedding(
        row.id,
        boardValue,
        row.title,
        row.content,
        embedding.vectorLiteral
      );

      if (updated) {
        updatedNotes.push(updated);
      }
    }

    return updatedNotes;
  }

  async reindexPendingEmbeddings(limit = 20): Promise<Note[]> {
    const safeLimit = Math.max(1, Math.min(limit, 100));
    const pending = await this.db.note.findMany({
      where: this.reindexCandidatesWhere(),
      orderBy: { updatedAt: "asc" },
      take: safeLimit,
      select: { id: true, boardId: true, title: true, content: true },
    });
    const updatedNotes: Note[] = [];

    for (const row of pending) {
      const embedding = await this.buildEmbedding(toEmbeddingText(row.title, row.content));

      if (!embedding.vectorLiteral || embedding.pending) {
        continue;
      }

      const updated = await this.updateReindexedEmbedding(
        row.id,
        row.boardId,
        row.title,
        row.content,
        embedding.vectorLiteral
      );

      if (updated) {
        updatedNotes.push(updated);
      }
    }

    return updatedNotes;
  }

  async countPendingEmbeddings(): Promise<number> {
    return this.db.note.count({ where: { embeddingPending: true } });
  }

  private async updateReindexedEmbedding(
    noteId: bigint,
    boardId: bigint,
    expectedTitle: string,
    expectedContent: string,
    vectorLiteral: string
  ): Promise<Note | null> {
    const updatedCount = await this.db.$executeRaw(Prisma.sql`
      UPDATE "notes"
      SET "embedding" = ${vectorLiteral}::vector,
          "embedding_model" = ${this.embeddingsService.model},
          "embedding_pending" = FALSE
      WHERE "id" = ${noteId}
        AND "board_id" = ${boardId}
        AND "title" = ${expectedTitle}
        AND "content" = ${expectedContent}
    `);

    if (updatedCount === 0) {
      return null;
    }

    const row = await this.db.note.findUnique({ where: { id: noteId } });
    return row ? this.toNote(row) : null;
  }
  private toNote(row: PrismaNoteRow | NoteRow): Note {
    if ("boardId" in row) {
      return {
        id: String(row.id),
        boardId: String(row.boardId),
        title: row.title,
        content: row.content,
        sortOrder: row.sortOrder,
        embeddingPending: row.embeddingPending,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        semanticScore: null,
        ownerId: row.ownerId,
      };
    }

    return {
      id: String(row.id),
      boardId: String(row.board_id),
      title: row.title,
      content: row.content,
      sortOrder: row.sort_order,
      embeddingPending: row.embedding_pending,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      semanticScore:
        row.semantic_score === undefined || row.semantic_score === null
          ? null
          : Number(row.semantic_score),
      ownerId: row.owner_id,
    };
  }
}