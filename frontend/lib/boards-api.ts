import { graphQLRequest } from "@/lib/graphql-client";
import type {
  Board,
  BoardCollaborator,
  BoardPermission,
  SharedBoardAccess,
} from "@/types/workspace";

export async function listBoards(): Promise<Board[]> {
  const data = await graphQLRequest<{ listBoards: Board[] }>(
    `
    query ListBoards {
      listBoards {
        id
        ownerId
        name
        shareLinkActive
        sharePermission
      }
    }
    `
  );

  return data.listBoards;
}

export async function listBoardCollaborators(boardId: string): Promise<BoardCollaborator[]> {
  const data = await graphQLRequest<{ listBoardCollaborators: BoardCollaborator[] }>(
    `
    query ListBoardCollaborators($boardId: ID!) {
      listBoardCollaborators(boardId: $boardId) {
        boardId
        email
        permission
      }
    }
    `,
    { boardId }
  );

  return data.listBoardCollaborators;
}

export async function accessSharedBoard(token: string): Promise<SharedBoardAccess> {
  const data = await graphQLRequest<{ accessSharedBoard: SharedBoardAccess }>(
    `
    query AccessSharedBoard($token: String!) {
      accessSharedBoard(token: $token) {
        permission
        board {
          id
          ownerId
          name
          shareLinkActive
          sharePermission
        }
      }
    }
    `,
    { token }
  );

  return data.accessSharedBoard;
}

export async function createBoard(name: string): Promise<Board> {
  const data = await graphQLRequest<{ createBoard: Board }>(
    `
    mutation CreateBoard($name: String!) {
      createBoard(name: $name) {
        id
        ownerId
        name
        shareLinkActive
        sharePermission
      }
    }
    `,
    { name }
  );

  return data.createBoard;
}

export async function deleteBoard(boardId: string): Promise<boolean> {
  const data = await graphQLRequest<{ deleteBoard: boolean }>(
    `
    mutation DeleteBoard($id: ID!) {
      deleteBoard(id: $id)
    }
    `,
    { id: boardId }
  );

  return data.deleteBoard;
}

export async function createShareLink(
  boardId: string,
  permission: BoardPermission
): Promise<string> {
  const data = await graphQLRequest<{ createShareLink: string }>(
    `
    mutation CreateShareLink($boardId: ID!, $permission: BoardPermission!) {
      createShareLink(boardId: $boardId, permission: $permission)
    }
    `,
    { boardId, permission }
  );

  return data.createShareLink;
}

export async function revokeShareLink(boardId: string): Promise<boolean> {
  const data = await graphQLRequest<{ revokeShareLink: boolean }>(
    `
    mutation RevokeShareLink($boardId: ID!) {
      revokeShareLink(boardId: $boardId)
    }
    `,
    { boardId }
  );

  return data.revokeShareLink;
}

export async function setBoardCollaborator(
  boardId: string,
  email: string,
  permission: BoardPermission
): Promise<BoardCollaborator> {
  const data = await graphQLRequest<{ setBoardCollaborator: BoardCollaborator }>(
    `
    mutation SetBoardCollaborator($boardId: ID!, $email: String!, $permission: BoardPermission!) {
      setBoardCollaborator(boardId: $boardId, email: $email, permission: $permission) {
        boardId
        email
        permission
      }
    }
    `,
    { boardId, email, permission }
  );

  return data.setBoardCollaborator;
}

export async function removeBoardCollaborator(
  boardId: string,
  email: string
): Promise<boolean> {
  const data = await graphQLRequest<{ removeBoardCollaborator: boolean }>(
    `
    mutation RemoveBoardCollaborator($boardId: ID!, $email: String!) {
      removeBoardCollaborator(boardId: $boardId, email: $email)
    }
    `,
    { boardId, email }
  );

  return data.removeBoardCollaborator;
}
