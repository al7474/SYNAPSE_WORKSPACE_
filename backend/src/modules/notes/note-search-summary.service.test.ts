import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatMessage } from "../note-import/openrouter-chat.client.js";
import { NoteSearchSummaryService } from "./note-search-summary.service.js";
import type { Note } from "./notes.types.js";

const searchInput = {
  ownerId: "owner",
  ownerMetadata: { ownerKind: "legacy" as const },
  boardId: "1",
};

function createNote(id: string, title: string, content: string): Note {
  return { id, boardId: "1", title, content, embeddingPending: false, semanticScore: 0.7 } as Note;
}

test("skips the model and returns no summary when no notes match", async () => {
  let chatCalls = 0;
  const service = new NoteSearchSummaryService(
    { semanticSearch: async () => [] },
    {
      complete: async () => {
        chatCalls += 1;
        return "unused";
      },
    }
  );

  const result = await service.summarize({ ...searchInput, query: "security" });

  assert.equal(result.summary, null);
  assert.deepEqual(result.sourceNotes, []);
  assert.equal(chatCalls, 0);
});

test("sends matching notes to the model as data and returns its trimmed summary", async () => {
  let sentMessages: ChatMessage[] = [];
  const matches = [createNote("9", "Security priorities", "Rotate secrets.")];
  const service = new NoteSearchSummaryService(
    {
      semanticSearch: async (input) => {
        assert.equal(input.query, "secrets");
        assert.equal(input.minSimilarity, 0.5);
        return matches;
      },
    },
    {
      complete: async (messages: ChatMessage[]) => {
        sentMessages = messages;
        return "  Rotate the secrets.  ";
      },
    }
  );

  const result = await service.summarize({ ...searchInput, query: "  secrets  " });

  assert.equal(result.summary, "Rotate the secrets.");
  assert.deepEqual(result.sourceNotes, matches);
  assert.match(sentMessages[1].content, /<notes>[\s\S]*Rotate secrets\.[\s\S]*<\/notes>/);
});

test("rejects queries shorter than three characters", async () => {
  const service = new NoteSearchSummaryService(
    { semanticSearch: async () => [] },
    { complete: async () => "" }
  );

  await assert.rejects(
    service.summarize({ ...searchInput, query: "ab" }),
    /at least 3 characters/
  );
});
