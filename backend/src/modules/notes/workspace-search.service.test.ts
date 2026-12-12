import assert from "node:assert/strict";
import { test } from "node:test";
import { isGoalComplete } from "./goal-progress.js";
import type { Board, Note } from "./notes.types.js";
import { rankProjects, scoreProjectName, WorkspaceSearchService } from "./workspace-search.service.js";

function createBoard(id: string, name: string): Board {
  return { id, name } as Board;
}

function createNote(id: string, boardId: string, title: string, semanticScore: number): Note {
  return { id, boardId, title, content: "", semanticScore } as Note;
}

test("matches project names ignoring case, accents and partial words", () => {
  assert.equal(scoreProjectName("Lanzamiento Móvil", "lanzamiento movil"), 1);
  assert.equal(scoreProjectName("Q3 Marketing Launch", "marketing"), 0.9);
  assert.ok(scoreProjectName("Marketing launch plan", "launch market") > 0.5);
  assert.equal(scoreProjectName("Backend refactor", "design"), 0);
});

test("ranks projects by name match or related notes and drops unrelated projects", () => {
  const boards = [
    createBoard("1", "Website redesign"),
    createBoard("2", "Personal"),
    createBoard("3", "Infrastructure"),
  ];
  const relatedNotes = [
    createNote("10", "3", "Rotate database credentials", 0.71),
    createNote("11", "3", "", 0.62),
    createNote("12", "2", "Buy a new keyboard", 0.55),
  ];

  const projects = rankProjects(boards, ["database security"], relatedNotes);

  assert.deepEqual(
    projects.map((project) => project.board.id),
    ["3", "2"]
  );
  assert.equal(projects[0].relatedNoteCount, 2);
  assert.deepEqual(projects[0].relatedNoteTitles, ["Rotate database credentials", "Untitled"]);
  assert.ok(projects[0].score > 0.71, "additional related notes add a small bonus");
  assert.equal(projects[0].nameMatched, false);
});

test("returns name-matched projects when semantic search is unavailable", async () => {
  const boards = [createBoard("1", "Website redesign"), createBoard("2", "Infrastructure")];
  const service = new WorkspaceSearchService({
    assertOperationAllowed: async () => undefined,
    listBoards: async () => boards,
    accessSharedBoard: async () => {
      throw new Error("Shared board not found");
    },
    searchNotesInAuthorizedBoards: async () => null,
    summarizeBoardGoals: async (boardIds) =>
      new Map(boardIds.map((boardId) => [boardId, { goalCount: 4, completedGoalCount: 1 }])),
  });

  const result = await service.searchMany({
    ownerId: "owner",
    ownerMetadata: { ownerKind: "legacy" },
    queries: ["redesign"],
    shareToken: "revoked-token",
  });

  assert.equal(result.semanticSearchAvailable, false);
  assert.deepEqual(result.notes, []);
  assert.equal(result.projects.length, 1);
  assert.equal(result.projects[0].board.id, "1");
  assert.equal(result.projects[0].completedGoalCount, 1);
});

test("merges notes from several queries by their best score and tolerates a failed query", async () => {
  const service = new WorkspaceSearchService({
    assertOperationAllowed: async () => undefined,
    listBoards: async () => [createBoard("3", "Infrastructure")],
    accessSharedBoard: async () => {
      throw new Error("unused");
    },
    searchNotesInAuthorizedBoards: async (_boardIds, query) =>
      query === "docker"
        ? [createNote("10", "3", "Dockerfile", 0.4), createNote("11", "3", "Compose", 0.3)]
        : query === "containers"
          ? [createNote("11", "3", "Compose", 0.6)]
          : null,
    summarizeBoardGoals: async () => new Map(),
  });

  const result = await service.searchMany({
    ownerId: "owner",
    ownerMetadata: { ownerKind: "legacy" },
    queries: ["docker", "containers", "failing query"],
  });

  assert.equal(result.semanticSearchAvailable, true);
  assert.deepEqual(
    result.notes.map((note) => [note.id, note.semanticScore]),
    [["11", 0.6], ["10", 0.4]]
  );
  assert.equal(result.projects[0].relatedNoteCount, 2);
});

test("counts a goal as complete only when every non-empty subtask is checked", () => {
  assert.equal(isGoalComplete("### Launch\n- [x] Ship\n- [X] Announce"), true);
  assert.equal(isGoalComplete("### Launch\n- [x] Ship\n- [ ] Announce"), false);
  assert.equal(isGoalComplete("Plain description without subtasks"), false);
  assert.equal(isGoalComplete("- [x] Done\n```\n- [ ] ignored inside code\n```"), true);
  assert.equal(isGoalComplete("### Heading title\n- [x] "), true);
  assert.equal(isGoalComplete("- [ ] "), false);
});
