import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { OpenRouterEmbeddingsService } from "../modules/embeddings/openrouter-embeddings.service.js";
import { NotesService } from "../modules/notes/notes.service.js";
import { PostgresNotePubSub } from "../modules/subscriptions/postgres-note-pubsub.js";
import {
  NOTE_CONTENT_MAX_CHARACTERS,
  NoteConflictError,
  NoteInputError,
} from "../modules/notes/notes.validation.js";

const databaseUrl = process.env.DATABASE_URL;
const embedding = Array.from({ length: 1024 }, (_, index) => (index === 0 ? 1 : 0));
const legacyOwnerMetadata = { ownerKind: "legacy" as const };

let db: PrismaClient;

function createEmbeddingResponse(): Response {
  return new Response(JSON.stringify({ data: [{ embedding }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function createNotesService(fetchImpl: typeof fetch): NotesService {
  const embeddingsService = new OpenRouterEmbeddingsService(
    "ci-mock-openrouter-key",
    "ci-mock-embedding-model",
    embedding.length,
    { fetchImpl, retryDelayMs: 0 }
  );

  return new NotesService(db, embeddingsService);
}

async function deleteBoard(boardId: string): Promise<void> {
  await db.board.delete({ where: { id: BigInt(boardId) } });
}

before(async () => {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required for integration tests");
  }

  db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  await db.$connect();
});

after(async () => {
  await db?.$disconnect();
});

/** Embeddings are generated in the background after a write, so tests wait for that job to finish. */
async function waitForEmbeddingToSettle(noteId: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const current = await db.note.findUniqueOrThrow({ where: { id: BigInt(noteId) } });

    if (!current.embeddingPending) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw new Error(`Embedding for note ${noteId} did not settle in time`);
}

test("persists notes and searches migrated pgvector data with a mocked OpenRouter", async () => {
  const ownerId = `ci-integration-owner-${process.pid}-${Date.now()}`;
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    calls.push(`${String(input)}:${String(init?.body)}`);
    return createEmbeddingResponse();
  };
  const notes = createNotesService(fetchImpl);
  const board = await notes.createBoard(ownerId, "CI integration board", legacyOwnerMetadata);

  try {
    const created = await notes.createNote({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      title: "Integration note",
      content: "PostgreSQL and pgvector integration content",
    });

    assert.equal(created.embeddingPending, true);
    await waitForEmbeddingToSettle(created.id);
    assert.equal(calls.length, 1);

    const stored = await db.note.findUniqueOrThrow({ where: { id: BigInt(created.id) } });
    const dimensions = await db.$queryRaw<Array<{ dimensions: number }>>`
      SELECT vector_dims("embedding") AS dimensions
      FROM "notes"
      WHERE "id" = ${BigInt(created.id)}
    `;

    assert.equal(stored.embeddingPending, false);
    assert.equal(Number(dimensions[0].dimensions), embedding.length);

    const matches = await notes.semanticSearch({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      query: "PostgreSQL and pgvector integration content",
    });

    assert.equal(matches[0]?.id, created.id);
    assert.equal(calls.length, 2);
  } finally {
    await deleteBoard(board.id);
  }
});

test("persists board note order and places new notes first", async () => {
  const ownerId = `ci-order-owner-${process.pid}-${Date.now()}`;
  const notes = createNotesService(async () => createEmbeddingResponse());
  const board = await notes.createBoard(ownerId, "CI note ordering board", legacyOwnerMetadata);
  const listNotes = () => notes.listNotes({
    ownerId,
    ownerMetadata: legacyOwnerMetadata,
    boardId: board.id,
  });

  try {
    const first = await notes.createNote({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      title: "First note",
      content: "First note content",
    });
    const second = await notes.createNote({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      title: "Second note",
      content: "Second note content",
    });
    const third = await notes.createNote({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      title: "Third note",
      content: "Third note content",
    });

    assert.deepEqual((await listNotes()).map((note) => note.id), [third.id, second.id, first.id]);

    await assert.rejects(
      notes.reorderNotes({
        ownerId,
        ownerMetadata: legacyOwnerMetadata,
        boardId: board.id,
        noteIds: [first.id],
      }),
      { message: "Note order must include every note on the board" }
    );

    const reordered = await notes.reorderNotes({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      noteIds: [first.id, third.id, second.id],
    });

    assert.deepEqual(reordered.map((note) => note.id), [first.id, third.id, second.id]);

    const newest = await notes.createNote({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      title: "Newest note",
      content: "Newest note content",
    });

    assert.deepEqual(
      (await listNotes()).map((note) => note.id),
      [newest.id, first.id, third.id, second.id]
    );

    const persistedOrder = await db.note.findMany({
      where: { boardId: BigInt(board.id) },
      orderBy: { sortOrder: "asc" },
      select: { id: true },
    });

    assert.deepEqual(
      persistedOrder.map((note) => String(note.id)),
      [newest.id, first.id, third.id, second.id]
    );
  } finally {
    await deleteBoard(board.id);
  }
});

test("does not overwrite content edited while a pending embedding is generated", async () => {
  const ownerId = `ci-stale-owner-${process.pid}-${Date.now()}`;
  const notes = createNotesService(async () => {
    await db.note.update({
      where: { id: pendingNoteId },
      data: { content: "Fresh user edit", updatedAt: new Date() },
    });
    return createEmbeddingResponse();
  });
  const board = await notes.createBoard(ownerId, "CI stale embedding board", legacyOwnerMetadata);
  const pendingNote = await db.note.create({
    data: {
      ownerId,
      ownerKind: "legacy",
      boardId: BigInt(board.id),
      title: "Pending note",
      content: "Content captured by the reindex worker",
      embeddingPending: true,
    },
  });
  const pendingNoteId = pendingNote.id;

  try {
    const reindexed = await notes.reindexPendingEmbeddingsForBoard(
      ownerId,
      undefined,
      board.id,
      undefined,
      20,
      legacyOwnerMetadata
    );
    const current = await db.note.findUniqueOrThrow({ where: { id: pendingNote.id } });
    const embeddingState = await db.$queryRaw<Array<{ has_embedding: boolean }>>`
      SELECT "embedding" IS NOT NULL AS has_embedding
      FROM "notes"
      WHERE "id" = ${pendingNote.id}
    `;

    assert.deepEqual(reindexed, []);
    assert.equal(current.content, "Fresh user edit");
    assert.equal(current.embeddingPending, true);
    assert.equal(embeddingState[0].has_embedding, false);
  } finally {
    await deleteBoard(board.id);
  }
});

test("reindexes notes embedded by another model without changing updated_at", async () => {
  const ownerId = `ci-model-owner-${process.pid}-${Date.now()}`;
  const notes = createNotesService(async () => createEmbeddingResponse());
  const board = await notes.createBoard(ownerId, "CI embedding model board", legacyOwnerMetadata);
  const staleNote = await db.note.create({
    data: {
      ownerId,
      ownerKind: "legacy",
      boardId: BigInt(board.id),
      title: "Embedded before the model change",
      content: "Vector produced by a previous model",
      embeddingPending: false,
      embeddingModel: "previous-embedding-model",
    },
  });
  const originalUpdatedAt = staleNote.updatedAt;

  try {
    const reindexed = await notes.reindexPendingEmbeddingsForBoard(
      ownerId,
      undefined,
      board.id,
      undefined,
      20,
      legacyOwnerMetadata
    );
    const current = await db.note.findUniqueOrThrow({ where: { id: staleNote.id } });

    assert.equal(reindexed.length, 1);
    assert.equal(current.embeddingModel, "ci-mock-embedding-model");
    assert.equal(current.embeddingPending, false);
    assert.equal(current.updatedAt.getTime(), originalUpdatedAt.getTime());
  } finally {
    await deleteBoard(board.id);
  }
});

function embeddedInputOf(body: BodyInit | null | undefined): string {
  return (JSON.parse(String(body)) as { input: string }).input;
}

test("rejects saves based on an outdated note version and oversized content", async () => {
  const ownerId = `ci-conflict-owner-${process.pid}-${Date.now()}`;
  const notes = createNotesService(async () => createEmbeddingResponse());
  const board = await notes.createBoard(ownerId, "CI conflict board", legacyOwnerMetadata);

  try {
    const created = await notes.createNote({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      title: "Goal",
      content: "First",
    });
    const current = await notes.updateNote({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      id: created.id,
      content: "Second",
      expectedUpdatedAt: created.updatedAt,
    });

    await assert.rejects(
      notes.updateNote({
        ownerId,
        ownerMetadata: legacyOwnerMetadata,
        boardId: board.id,
        id: created.id,
        content: "Stale write",
        expectedUpdatedAt: created.updatedAt,
      }),
      NoteConflictError
    );
    await assert.rejects(
      notes.updateNote({
        ownerId,
        ownerMetadata: legacyOwnerMetadata,
        boardId: board.id,
        id: created.id,
        content: "x".repeat(NOTE_CONTENT_MAX_CHARACTERS + 1),
        expectedUpdatedAt: current.updatedAt,
      }),
      NoteInputError
    );

    const stored = await db.note.findUniqueOrThrow({ where: { id: BigInt(created.id) } });
    assert.equal(stored.content, "Second");
  } finally {
    await deleteBoard(board.id);
  }
});

test("note events published by one instance reach subscribers on another", async () => {
  const ownerId = `ci-realtime-owner-${process.pid}-${Date.now()}`;
  const notes = createNotesService(async () => createEmbeddingResponse());
  const board = await notes.createBoard(ownerId, "CI realtime board", legacyOwnerMetadata);
  const notify = async (channel: string, payload: string): Promise<void> => {
    await db.$executeRaw`SELECT pg_notify(${channel}, ${payload})`;
  };
  const options = {
    connectionString: databaseUrl ?? "",
    readNote: (noteId: string) => notes.findNoteForEvent(noteId),
    notify,
  };
  const publisher = new PostgresNotePubSub(options);
  const receiver = new PostgresNotePubSub(options);

  try {
    await publisher.start();
    await receiver.start();

    const note = await notes.createNote({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      title: "Realtime goal",
      content: "Before",
    });
    const updated = await notes.updateNote({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      id: note.id,
      content: "Realtime body",
    });
    const iterator = receiver.subscribe("NOTE_UPDATED")[Symbol.asyncIterator]();
    const received = iterator.next();

    await publisher.publish("NOTE_UPDATED", updated);
    const result = await Promise.race([
      received,
      new Promise<never>((_resolve, reject) =>
        setTimeout(() => reject(new Error("No realtime event received")), 5_000)
      ),
    ]);

    assert.equal(result.done, false);
    assert.equal(result.value?.id, note.id);
    assert.equal(result.value?.content, "Realtime body");
    await iterator.return?.();
  } finally {
    await publisher.stop();
    await receiver.stop();
    await deleteBoard(board.id);
  }
});

test("embeds title and content together and regenerates when only the title changes", async () => {
  const ownerId = `ci-title-owner-${process.pid}-${Date.now()}`;
  const embeddedInputs: string[] = [];
  const notes = createNotesService(async (_input, init) => {
    embeddedInputs.push(embeddedInputOf(init?.body));
    return createEmbeddingResponse();
  });
  const board = await notes.createBoard(ownerId, "CI title embedding board", legacyOwnerMetadata);

  try {
    const created = await notes.createNote({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      title: "Original title",
      content: "Shared body",
    });
    const updated = await notes.updateNote({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      id: created.id,
      title: "Renamed title",
    });
    await waitForEmbeddingToSettle(created.id);
    const stored = await db.$queryRaw<Array<{ has_embedding: boolean }>>`
      SELECT "embedding" IS NOT NULL AS has_embedding
      FROM "notes"
      WHERE "id" = ${BigInt(created.id)}
    `;

    assert.deepEqual(embeddedInputs, ["Original title\n\nShared body", "Renamed title\n\nShared body"]);
    assert.equal(updated.embeddingPending, true);
    assert.equal(stored[0].has_embedding, true);
  } finally {
    await deleteBoard(board.id);
  }
});

test("keeps the previous embedding searchable when regeneration fails", async () => {
  const ownerId = `ci-fallback-owner-${process.pid}-${Date.now()}`;
  const healthyNotes = createNotesService(async () => createEmbeddingResponse());
  const failingNotes = createNotesService(async () => {
    throw new Error("OpenRouter unavailable");
  });
  const board = await healthyNotes.createBoard(ownerId, "CI failed regeneration board", legacyOwnerMetadata);

  try {
    const created = await healthyNotes.createNote({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      title: "Stable title",
      content: "Stable body",
    });
    const updated = await failingNotes.updateNote({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      id: created.id,
      content: "Edited while offline",
    });
    const stored = await db.$queryRaw<Array<{ has_embedding: boolean }>>`
      SELECT "embedding" IS NOT NULL AS has_embedding
      FROM "notes"
      WHERE "id" = ${BigInt(created.id)}
    `;
    const matches = await healthyNotes.semanticSearch({
      ownerId,
      ownerMetadata: legacyOwnerMetadata,
      boardId: board.id,
      query: "Stable body",
    });

    assert.equal(updated.content, "Edited while offline");
    assert.equal(updated.embeddingPending, true);
    assert.equal(stored[0].has_embedding, true);
    assert.equal(matches[0]?.id, created.id);
  } finally {
    await deleteBoard(board.id);
  }
});

test("does not overwrite a title edited while a pending embedding is generated", async () => {
  const ownerId = `ci-stale-title-owner-${process.pid}-${Date.now()}`;
  const notes = createNotesService(async () => {
    await db.note.update({
      where: { id: pendingNote.id },
      data: { title: "Fresh title", updatedAt: new Date() },
    });
    return createEmbeddingResponse();
  });
  const board = await notes.createBoard(ownerId, "CI stale title board", legacyOwnerMetadata);
  const pendingNote = await db.note.create({
    data: {
      ownerId,
      ownerKind: "legacy",
      boardId: BigInt(board.id),
      title: "Pending title",
      content: "Content captured by the reindex worker",
      embeddingPending: true,
    },
  });

  try {
    const reindexed = await notes.reindexPendingEmbeddingsForBoard(
      ownerId,
      undefined,
      board.id,
      undefined,
      20,
      legacyOwnerMetadata
    );
    const current = await db.note.findUniqueOrThrow({ where: { id: pendingNote.id } });

    assert.deepEqual(reindexed, []);
    assert.equal(current.title, "Fresh title");
    assert.equal(current.embeddingPending, true);
  } finally {
    await deleteBoard(board.id);
  }
});

