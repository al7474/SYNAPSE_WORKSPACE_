import { graphQLRequest } from "@/lib/graphql-client";
import type { Board, Note } from "@/types/workspace";

export type ProjectSearchResult = {
  board: Board;
  score: number;
  nameMatched: boolean;
  relatedNoteCount: number;
  relatedNoteTitles: string[];
  goalCount: number;
  completedGoalCount: number;
};

const BOARD_FIELDS = `
  id
  ownerId
  name
  shareLinkActive
  sharePermission
`;

const NOTE_FIELDS = `
  id
  boardId
  title
  content
  sortOrder
  embeddingPending
  semanticScore
  createdAt
  updatedAt
`;

const PROJECT_FIELDS = `
  board { ${BOARD_FIELDS} }
  score
  nameMatched
  relatedNoteCount
  relatedNoteTitles
  goalCount
  completedGoalCount
`;

export type AgentMessage = {
  role: "user" | "assistant";
  content: string;
};

export type WorkspaceAgentAnswer = {
  /** Null when nothing related was found or the AI model was unavailable. */
  answer: string | null;
  searchQueries: string[];
  /** Notes the answer can cite; citation [n] refers to sources[n - 1]. */
  sources: Note[];
  citedSourceNumbers: number[];
  projects: ProjectSearchResult[];
  recommendedProject: Board | null;
  semanticSearchAvailable: boolean;
};

export async function askWorkspaceAgent(input: {
  question: string;
  history: AgentMessage[];
  shareToken: string | null;
}): Promise<WorkspaceAgentAnswer> {
  const data = await graphQLRequest<{ askWorkspaceAgent: WorkspaceAgentAnswer }>(
    `
    query AskWorkspaceAgent($question: String!, $history: [AgentMessageInput!], $shareToken: String) {
      askWorkspaceAgent(question: $question, history: $history, shareToken: $shareToken) {
        answer
        searchQueries
        sources { ${NOTE_FIELDS} }
        citedSourceNumbers
        projects { ${PROJECT_FIELDS} }
        recommendedProject { ${BOARD_FIELDS} }
        semanticSearchAvailable
      }
    }
    `,
    input
  );

  return data.askWorkspaceAgent;
}
