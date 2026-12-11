import type { PrismaClient } from "@prisma/client";
import type { OwnerMetadata } from "../auth/auth.types.js";
import type {
  Board,
  BoardCollaborator,
  BoardPermission,
  SharedBoardAccess,
} from "./notes.types.js";
import {
  buildOwnerWhere,
  generateShareToken,
  hashesMatch,
  hashShareToken,
  isBoardOwner,
  matchesShareToken,
  parseId,
  requireBoardAccess,
  toBoard,
  toBoardCollaborator,
} from "./board-access.js";

export class BoardsService {
  constructor(private readonly db: PrismaClient) {}

  private parseOwnerReference(value: string | null | undefined, resourceName: string): bigint {
    if (!value) {
      throw new Error(`Missing ${resourceName} owner reference`);
    }

    return parseId(value, resourceName);
  }

  async listBoards(
    ownerId: string,
    userEmail: string | undefined,
    ownerMetadata: OwnerMetadata
  ): Promise<Board[]> {
    const ownedRows = await this.db.board.findMany({
      where: buildOwnerWhere(ownerId, ownerMetadata),
      orderBy: { updatedAt: "desc" },
    });
    const ownedBoards = ownedRows.map((row) => toBoard(row));
    const normalizedEmail = userEmail?.trim().toLowerCase();

    if (!normalizedEmail) {
      if (ownedBoards.length === 0) {
        return this.ensureDefaultBoard(ownerId, ownerMetadata);
      }

      return ownedBoards;
    }

    const collaboratorRows = await this.db.board.findMany({
      where: {
        collaborators: {
          some: { invitedEmail: normalizedEmail },
        },
      },
      orderBy: { updatedAt: "desc" },
    });
    const merged = [...ownedBoards];

    for (const row of collaboratorRows) {
      const board = toBoard(row);

      if (!merged.some((current) => current.id === board.id)) {
        merged.push(board);
      }
    }

    if (merged.length === 0) {
      return this.ensureDefaultBoard(ownerId, ownerMetadata);
    }

    return merged;
  }

  /**
   * Creates the first board for an owner exactly once. Concurrent list requests (for example
   * React StrictMode) serialize on an owner-scoped advisory lock and re-check before creating.
   */
  private async ensureDefaultBoard(ownerId: string, ownerMetadata: OwnerMetadata): Promise<Board[]> {
    const lockKey = `default-board:${ownerId}`;

    return this.db.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

      const ownerWhere = buildOwnerWhere(ownerId, ownerMetadata);
      const existingRows = await transaction.board.findMany({
        where: ownerWhere,
        orderBy: { updatedAt: "desc" },
      });

      if (existingRows.length > 0) {
        return existingRows.map((row) => toBoard(row));
      }

      return [await this.createBoard(ownerId, "My First Board", ownerMetadata)];
    });
  }

  async listBoardCollaborators(
    ownerId: string,
    boardId: string,
    ownerMetadata: OwnerMetadata
  ): Promise<BoardCollaborator[]> {
    const boardValue = parseId(boardId, "Board");
    const ownerCheck = await this.db.board.findFirst({
      where: {
        AND: [{ id: boardValue }, buildOwnerWhere(ownerId, ownerMetadata)],
      },
      select: { id: true },
    });

    if (!ownerCheck) {
      throw new Error("Board not found");
    }

    const rows = await this.db.boardCollaborator.findMany({
      where: { boardId: boardValue },
      orderBy: { updatedAt: "desc" },
    });

    return rows.map((row) => toBoardCollaborator(row));
  }

  async setBoardCollaborator(
    ownerId: string,
    boardId: string,
    email: string,
    permission: BoardPermission,
    ownerMetadata: OwnerMetadata
  ): Promise<BoardCollaborator> {
    const boardValue = parseId(boardId, "Board");
    const ownerCheck = await this.db.board.findFirst({
      where: {
        AND: [{ id: boardValue }, buildOwnerWhere(ownerId, ownerMetadata)],
      },
      select: { id: true },
    });

    if (!ownerCheck) {
      throw new Error("Board not found");
    }

    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedEmail.includes("@")) {
      throw new Error("Collaborator email is invalid");
    }

    const row = await this.db.boardCollaborator.upsert({
      where: {
        boardId_invitedEmail: {
          boardId: boardValue,
          invitedEmail: normalizedEmail,
        },
      },
      create: {
        boardId: boardValue,
        invitedEmail: normalizedEmail,
        permission,
      },
      update: {
        permission,
        updatedAt: new Date(),
      },
    });

    return toBoardCollaborator(row);
  }

  async removeBoardCollaborator(
    ownerId: string,
    boardId: string,
    email: string,
    ownerMetadata: OwnerMetadata
  ): Promise<boolean> {
    const boardValue = parseId(boardId, "Board");
    const ownerCheck = await this.db.board.findFirst({
      where: {
        AND: [{ id: boardValue }, buildOwnerWhere(ownerId, ownerMetadata)],
      },
      select: { id: true },
    });

    if (!ownerCheck) {
      throw new Error("Board not found");
    }

    const result = await this.db.boardCollaborator.deleteMany({
      where: {
        boardId: boardValue,
        invitedEmail: email.trim().toLowerCase(),
      },
    });

    return result.count > 0;
  }

  async createBoard(
    ownerId: string,
    name: string,
    ownerMetadata: OwnerMetadata
  ): Promise<Board> {
    const trimmed = name.trim();

    if (!trimmed) {
      throw new Error("Board name is required");
    }

    const row = await this.db.board.create({
      data: {
        ownerId,
        ownerKind: ownerMetadata.ownerKind,
        ownerUserId:
          ownerMetadata.ownerKind === "user"
            ? this.parseOwnerReference(ownerMetadata.ownerUserId, "user")
            : null,
        ownerGuestSessionId:
          ownerMetadata.ownerKind === "guest"
            ? this.parseOwnerReference(ownerMetadata.ownerGuestSessionId, "guest session")
            : null,
        name: trimmed,
      },
    });

    return toBoard(row);
  }

  async updateBoard(
    ownerId: string,
    boardId: string,
    name: string,
    ownerMetadata: OwnerMetadata
  ): Promise<Board> {
    const trimmed = name.trim();

    if (!trimmed) {
      throw new Error("Board name is required");
    }

    const result = await this.db.board.updateMany({
      where: {
        AND: [{ id: parseId(boardId, "Board") }, buildOwnerWhere(ownerId, ownerMetadata)],
      },
      data: {
        name: trimmed,
        updatedAt: new Date(),
      },
    });

    if (result.count === 0) {
      throw new Error("Board not found");
    }

    const row = await this.db.board.findUniqueOrThrow({
      where: { id: parseId(boardId, "Board") },
    });

    return toBoard(row);
  }

  async deleteBoard(
    ownerId: string,
    boardId: string,
    ownerMetadata: OwnerMetadata
  ): Promise<boolean> {
    const result = await this.db.board.deleteMany({
      where: {
        AND: [{ id: parseId(boardId, "Board") }, buildOwnerWhere(ownerId, ownerMetadata)],
      },
    });

    return result.count > 0;
  }

  async createShareLink(
    ownerId: string,
    boardId: string,
    permission: BoardPermission,
    ownerMetadata: OwnerMetadata
  ): Promise<string> {
    const token = generateShareToken();
    const result = await this.db.board.updateMany({
      where: {
        AND: [{ id: parseId(boardId, "Board") }, buildOwnerWhere(ownerId, ownerMetadata)],
      },
      data: {
        shareTokenHash: hashShareToken(token),
        sharePermission: permission,
        updatedAt: new Date(),
      },
    });

    if (result.count === 0) {
      throw new Error("Board not found");
    }

    return token;
  }

  async revokeShareLink(
    ownerId: string,
    boardId: string,
    ownerMetadata: OwnerMetadata
  ): Promise<boolean> {
    const result = await this.db.board.updateMany({
      where: {
        AND: [{ id: parseId(boardId, "Board") }, buildOwnerWhere(ownerId, ownerMetadata)],
      },
      data: {
        shareTokenHash: null,
        updatedAt: new Date(),
      },
    });

    return result.count > 0;
  }

  async accessSharedBoard(
    ownerId: string,
    userEmail: string | undefined,
    token: string,
    ownerMetadata: OwnerMetadata
  ): Promise<SharedBoardAccess> {
    const row = await this.db.board.findUnique({
      where: { shareTokenHash: hashShareToken(token) },
    });

    if (!row) {
      throw new Error("Shared board not found");
    }

    const board = toBoard(row);

    if (isBoardOwner(board, ownerId, ownerMetadata)) {
      return { board, permission: "edit" };
    }

    if (userEmail) {
      const collaborator = await this.db.boardCollaborator.findFirst({
        where: {
          boardId: board.id ? BigInt(board.id) : 0n,
          invitedEmail: userEmail.trim().toLowerCase(),
        },
      });

      if (collaborator) {
        return {
          board,
          permission: collaborator.permission as BoardPermission,
        };
      }
    }

    return { board, permission: board.sharePermission };
  }

  async assertBoardAccess(
    ownerId: string,
    userEmail: string | undefined,
    boardId: string,
    shareToken: string | undefined,
    requireEdit: boolean,
    ownerMetadata: OwnerMetadata
  ): Promise<void> {
    await requireBoardAccess(
      this.db,
      ownerId,
      userEmail,
      boardId,
      shareToken ?? null,
      requireEdit,
      ownerMetadata
    );
  }

  async resolveShareTokenHash(boardId: string, shareToken: string): Promise<string> {
    const row = await this.db.board.findUnique({ where: { id: parseId(boardId, "Board") } });

    if (!row) {
      throw new Error("Board not found");
    }

    const board = toBoard(row);

    if (!board.shareTokenHash || !matchesShareToken(board, shareToken)) {
      throw new Error("Access denied for this board");
    }

    return board.shareTokenHash;
  }

  async assertShareLinkActive(boardId: string, shareTokenHash: string): Promise<void> {
    const row = await this.db.board.findUnique({
      where: { id: parseId(boardId, "Board") },
      select: { shareTokenHash: true },
    });

    if (!row?.shareTokenHash || !hashesMatch(row.shareTokenHash, shareTokenHash)) {
      throw new Error("Access denied for this board");
    }
  }
}
