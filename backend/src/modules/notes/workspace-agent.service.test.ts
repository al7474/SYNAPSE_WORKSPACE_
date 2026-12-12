import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatMessage } from "../note-import/openrouter-chat.client.js";
import type {
  Board,
  Note,
  ProjectSearchResult,
  WorkspaceSearchInput,
  WorkspaceSearchResult,
} from "./notes.types.js";
import {
  normalizeAgentHistory,
  normalizeCitations,
  WorkspaceAgentService,
} from "./workspace-agent.service.js";

const identity = {
  ownerId: "owner",
  ownerMetadata: { ownerKind: "legacy" as const },
};

function createProject(board: Board): ProjectSearchResult {
  return {
    board,
    score: 0.8,
    nameMatched: false,
    relatedNoteCount: 1,
    relatedNoteTitles: ["Container setup"],
    goalCount: 2,
    completedGoalCount: 1,
  };
}

function createNote(id: string, boardId: string, title: string, content: string): Note {
  return { id, boardId, title, content, embeddingPending: false, semanticScore: 0.7 } as Note;
}

const infraBoard = { id: "7", name: "Infrastructure" } as Board;
const dockerResults: WorkspaceSearchResult = {
  projects: [createProject(infraBoard)],
  notes: [createNote("9", "7", "Container setup", "- [ ] Write the Dockerfile")],
  semanticSearchAvailable: true,
};

/** Replies with each scripted response in order; an Error entry simulates an unavailable model. */
function scriptedChat(replies: Array<string | Error>, sentMessages: ChatMessage[][] = []) {
  return {
    complete: (async (messages: ChatMessage[], parseContent?: (content: string) => unknown) => {
      sentMessages.push(messages);
      const reply = replies.shift();

      if (reply === undefined || reply instanceof Error) {
        throw reply ?? new Error("No scripted reply");
      }

      return parseContent ? parseContent(reply) : reply;
    }) as never,
  };
}

test("plans standalone queries from the conversation and answers with valid citations only", async () => {
  const sentMessages: ChatMessage[][] = [];
  const searchInputs: WorkspaceSearchInput[] = [];
  const service = new WorkspaceAgentService(
    {
      searchMany: async (input) => {
        searchInputs.push(input);
        return dockerResults;
      },
    },
    scriptedChat(
      [
        '{"queries":["docker pending tasks","Docker pending tasks","container deployment"]}',
        '{"answer":"Write the Dockerfile [1, 4].","citedSources":[1,4],"recommendedProjectId":"999"}',
      ],
      sentMessages
    )
  );

  const result = await service.ask({
    ...identity,
    question: "Which ones are pending?",
    history: [
      { role: "user", content: "What do I have about Docker?" },
      { role: "assistant", content: "You have a container setup goal [1]." },
    ],
  });

  assert.deepEqual(searchInputs[0]?.queries, ["docker pending tasks", "container deployment"]);
  assert.match(sentMessages[0][1].content, /<user>\nWhat do I have about Docker\?\n<\/user>/);
  assert.match(sentMessages[1][1].content, /<note number="1" project="Infrastructure">[\s\S]*Dockerfile/);
  assert.equal(result.answer, "Write the Dockerfile [1].");
  assert.deepEqual(result.citedSourceNumbers, [1]);
  assert.equal(result.recommendedProject, null, "an unknown project id is ignored");
  assert.deepEqual(result.searchQueries, ["docker pending tasks", "container deployment"]);
});

test("falls back to the question as the query and still returns sources when the model is unavailable", async () => {
  let searchedQueries: string[] = [];
  const service = new WorkspaceAgentService(
    {
      searchMany: async (input) => {
        searchedQueries = input.queries;
        return dockerResults;
      },
    },
    scriptedChat([new Error("status 429"), new Error("status 429")])
  );

  const result = await service.ask({ ...identity, question: "  docker  ", history: [] });

  assert.deepEqual(searchedQueries, ["docker"]);
  assert.equal(result.answer, null);
  assert.equal(result.sources.length, 1);
  assert.equal(result.projects[0].board.id, "7");
});

test("skips the answer model when nothing related is found", async () => {
  const sentMessages: ChatMessage[][] = [];
  const service = new WorkspaceAgentService(
    { searchMany: async () => ({ projects: [], notes: [], semanticSearchAvailable: true }) },
    scriptedChat(['{"queries":["kubernetes"]}'], sentMessages)
  );

  const result = await service.ask({ ...identity, question: "kubernetes?", history: [] });

  assert.equal(result.answer, null);
  assert.equal(sentMessages.length, 1, "only the planning call is made");
});

test("keeps only recent non-empty history and rejects oversized histories", () => {
  const history = Array.from({ length: 8 }, (_, index) => ({
    role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
    content: index === 7 ? "   " : `message ${index}`,
  }));

  assert.deepEqual(
    normalizeAgentHistory(history).map((message) => message.content),
    ["message 1", "message 2", "message 3", "message 4", "message 5", "message 6"]
  );
  assert.throws(() => normalizeAgentHistory(Array.from({ length: 21 }, () => history[0])), /at most 20/);
});

test("normalizes grouped citations and drops markers without a source", () => {
  assert.deepEqual(normalizeCitations("See [2, 3] and [9] .", [5], 3), {
    answer: "See [2][3] and.",
    citedSourceNumbers: [2, 3],
  });
});
