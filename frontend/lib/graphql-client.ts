import { sendWithCsrf } from "./csrf-token";
import { GRAPHQL_ENDPOINT } from "./graphql-endpoint";

type GraphQLErrorPayload = {
  message: string;
  extensions?: { code?: string };
};

type GraphQLResponse<T> = {
  data?: T;
  errors?: GraphQLErrorPayload[];
};

/** Carries the stable server error code (for example NOTE_CONFLICT) so callers can react to it. */
export class GraphQLRequestError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code: string | undefined) {
    super(message);
    this.name = "GraphQLRequestError";
    this.code = code;
  }
}

export async function graphQLRequest<T>(
  query: string,
  variables?: Record<string, unknown>
): Promise<T> {
  const response = await sendWithCsrf((csrfToken) =>
    fetch(GRAPHQL_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfToken,
      },
      credentials: "include",
      body: JSON.stringify({ query, variables }),
    })
  );

  const payload = (await response.json()) as GraphQLResponse<T>;

  if (!response.ok || payload.errors?.length) {
    const message = payload.errors?.map((error) => error.message).join(" | ") || "GraphQL request failed";
    throw new GraphQLRequestError(message, payload.errors?.[0]?.extensions?.code);
  }

  if (!payload.data) {
    throw new Error("GraphQL request returned no data");
  }

  return payload.data;
}

export type NoteSubscriptionEventName = "noteUpdated" | "noteDeleted";

export type SubscriptionTicket = {
  ticket: string;
  expiresAt: string;
};

export async function requestSubscriptionTicket(
  boardId: string,
  shareToken: string,
  eventName: NoteSubscriptionEventName
): Promise<SubscriptionTicket> {
  const data = await graphQLRequest<{ createSubscriptionTicket: SubscriptionTicket }>(
    `
      mutation CreateSubscriptionTicket($boardId: ID!, $shareToken: String!, $event: SubscriptionEvent!) {
        createSubscriptionTicket(boardId: $boardId, shareToken: $shareToken, event: $event) {
          ticket
          expiresAt
        }
      }
    `,
    { boardId, shareToken, event: eventName }
  );

  return data.createSubscriptionTicket;
}

/** Share tokens never appear in the URL. Share-link subscriptions carry only a single-use ticket. */
export function buildNoteSubscriptionUrl(
  boardId: string,
  ticket: string | null,
  eventName: NoteSubscriptionEventName = "noteUpdated"
): string {
  const subscriptionQuery =
    eventName === "noteUpdated"
      ? `
        subscription NoteUpdated($boardId: ID!, $ticket: String) {
          noteUpdated(boardId: $boardId, ticket: $ticket) {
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
      `
      : `
        subscription NoteDeleted($boardId: ID!, $ticket: String) {
          noteDeleted(boardId: $boardId, ticket: $ticket)
        }
      `;

  const queryParam = encodeURIComponent(subscriptionQuery);
  const variablesParam = encodeURIComponent(JSON.stringify(ticket ? { boardId, ticket } : { boardId }));

  return `${GRAPHQL_ENDPOINT}?query=${queryParam}&variables=${variablesParam}`;
}
export { GRAPHQL_ENDPOINT };
