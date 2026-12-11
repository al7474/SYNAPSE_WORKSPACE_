import crypto from "node:crypto";
import type {
  Board as PrismaBoard,
  BoardCollaborator as PrismaBoardCollaborator,
  Prisma,
  PrismaClient,
} from "@prisma/client";
import type { OwnerKind, OwnerMetadata } from "../auth/auth.types.js";
import type { Board, BoardCollaborator, BoardPermission } from "./notes.types.js";

export type BoardRecord = Board & {
  shareTokenHash: string | null;
};

export type BoardAccess = {
  board: BoardRecord;
  permission: BoardPermission;
};

export function parseId(value: string, resourceName: string): bigint {
  try {
    const parsed = BigInt(value);

    if (parsed > 0n) {
      return parsed;
    }
  } catch {
    // GraphQL IDs are strings, but database identifiers must be positive BIGINT values.
  }

  throw new Error(`${resourceName} not found`);
}

export function buildOwnerWhere(
  ownerId: string,
  ownerMetadata: OwnerMetadata
): Prisma.BoardWhereInput {
  if (ownerMetadata.ownerKind === "user") {
    return {
      ownerKind: "user",
      ownerUserId: ownerMetadata.ownerUserId ? BigInt(ownerMetadata.ownerUserId) : -1n,
    };
  }

  if (ownerMetadata.ownerKind === "guest") {
    return {
      ownerKind: "guest",
      ownerGuestSessionId: ownerMetadata.ownerGuestSessionId
        ? BigInt(ownerMetadata.ownerGuestSessionId)
        : -1n,
    };
  }

  return {
    ownerKind: "legacy",
    ownerId,
  };
}

export function toBoard(row: PrismaBoard): BoardRecord {
  return {
    id: String(row.id),
    ownerId: row.ownerId,
    ownerKind: row.ownerKind as OwnerKind,
    ownerUserId: row.ownerUserId === null ? null : String(row.ownerUserId),
    ownerGuestSessionId:
      row.ownerGuestSessionId === null ? null : String(row.ownerGuestSessionId),
    name: row.name,
    shareLinkActive: row.shareTokenHash !== null,
    sharePermission: row.sharePermission as BoardPermission,
    shareTokenHash: row.shareTokenHash,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toBoardCollaborator(row: PrismaBoardCollaborator): BoardCollaborator {
  return {
    boardId: String(row.boardId),
    email: row.invitedEmail,
    userId: row.userId === null ? null : String(row.userId),
    permission: row.permission as BoardPermission,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function generateShareToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashShareToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function hashesMatch(storedHashHex: string, candidateHashHex: string): boolean {
  const storedHash = Buffer.from(storedHashHex, "hex");
  const candidateHash = Buffer.from(candidateHashHex, "hex");

  return (
    candidateHash.length === storedHash.length &&
    crypto.timingSafeEqual(candidateHash, storedHash)
  );
}

export function matchesShareToken(board: BoardRecord, token: string | null | undefined): boolean {
  if (!token || !board.shareTokenHash) {
    return false;
  }

  return hashesMatch(board.shareTokenHash, hashShareToken(token));
}

export function isBoardOwner(
  board: Board,
  ownerId: string,
  ownerMetadata: OwnerMetadata
): boolean {
  if (ownerMetadata.ownerKind === "user") {
    return board.ownerKind === "user" && board.ownerUserId === ownerMetadata.ownerUserId;
  }

  if (ownerMetadata.ownerKind === "guest") {
    return (
      board.ownerKind === "guest" &&
      board.ownerGuestSessionId === ownerMetadata.ownerGuestSessionId
    );
  }

  return board.ownerKind === "legacy" && board.ownerId === ownerId;
}

export async function requireBoardAccess(
  db: PrismaClient,
  ownerId: string,
  userEmail: string | undefined,
  boardId: string,
  shareToken: string | null | undefined,
  requireEdit: boolean,
  ownerMetadata: OwnerMetadata
): Promise<BoardAccess> {
  const boardValue = parseId(boardId, "Board");
  const boardRow = await db.board.findUnique({ where: { id: boardValue } });

  if (!boardRow) {
    throw new Error("Board not found");
  }

  const board = toBoard(boardRow);

  if (isBoardOwner(board, ownerId, ownerMetadata)) {
    return { board, permission: "edit" };
  }

  if (userEmail) {
    const collaborator = await db.boardCollaborator.findFirst({
      where: {
        boardId: boardValue,
        invitedEmail: userEmail.trim().toLowerCase(),
      },
    });

    if (collaborator) {
      const permission = collaborator.permission as BoardPermission;

      if (requireEdit && permission !== "edit") {
        throw new Error("This board is read-only for your user");
      }

      return { board, permission };
    }
  }

  if (!matchesShareToken(board, shareToken)) {
    throw new Error("Access denied for this board");
  }

  if (requireEdit && board.sharePermission !== "edit") {
    throw new Error("This shared board is read-only");
  }

  return { board, permission: board.sharePermission };
}
