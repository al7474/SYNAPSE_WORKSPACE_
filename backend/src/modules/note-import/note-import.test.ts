import assert from "node:assert/strict";
import test from "node:test";
import type { NotesService } from "../notes/notes.service.js";
import type { Note } from "../notes/notes.types.js";
import { buildNoteMarkdown, NoteAnalysisService, parseAnalysisResponse } from "./note-analysis.js";
import { OpenRouterChatClient } from "./openrouter-chat.client.js";
import type { ChatMessage } from "./openrouter-chat.client.js";
import {
  NoteImportService,
  parseNoteImportSource,
  type NoteImportIdentity,
} from "./note-import.service.js";

const identity: NoteImportIdentity = {
  ownerId: "owner-1",
  ownerMetadata: { ownerKind: "legacy" },
  boardId: "1",
};

function createNotesDouble(options: { accessDenied?: boolean } = {}) {
  const created: Array<{ title: string; content: string }> = [];
  const notesService = {
    assertBoardAccess: async () => {
      if (options.accessDenied) {
        throw new Error("Board not found");
      }
    },
    createNote: async (input: { title: string; content: string }) => {
      created.push({ title: input.title, content: input.content });
      return { id: "10", ...input } as unknown as Note;
    },
  };

  return { notesService: notesService as unknown as NotesService, created };
}

function createChatDouble(response: string | Error) {
  let calls = 0;
  const chatClient = {
    complete: async <T>(_messages: ChatMessage[], parseContent?: (content: string) => T) => {
      calls += 1;

      if (response instanceof Error) {
        throw response;
      }

      return parseContent ? parseContent(response) : response;
    },
  };

  return {
    chatClient: chatClient as Pick<OpenRouterChatClient, "complete">,
    getCalls: () => calls,
  };
}

test("extracts the JSON object from a model reply wrapped in prose or code fences", () => {
  const analysis = parseAnalysisResponse(
    'Here you go:\n```json\n{"title":" Launch plan ","goals":[{"title":"Ship beta","subtasks":["Write tests"]}]}\n```'
  );

  assert.equal(analysis.title, "Launch plan");
  assert.deepEqual(analysis.goals, [{ title: "Ship beta", subtasks: ["Write tests"] }]);
});

test("rejects model replies that do not match the analysis structure", () => {
  assert.throws(() => parseAnalysisResponse('{"title":"No goals","goals":[]}'), /structure/);
  assert.throws(() => parseAnalysisResponse("no json here"), /JSON object/);
});

test("builds BlockNote markdown with H3 goals and checklist subtasks", () => {
  const markdown = buildNoteMarkdown({
    title: "Plan",
    goals: [
      { title: "Research", subtasks: ["Read docs", "Compare vendors"] },
      { title: "Build", subtasks: [] },
    ],
  });

  assert.equal(
    markdown,
    "### Research\n\n- [ ] Read docs\n- [ ] Compare vendors\n\n### Build\n"
  );
});

test("creates an analyzed note from document text", async () => {
  const { notesService, created } = createNotesDouble();
  const chat = createChatDouble(
    '{"title":"Q3 plan","goals":[{"title":"Hire","subtasks":["Post job"]}]}'
  );
  const service = new NoteImportService(notesService, new NoteAnalysisService(chat.chatClient));

  const result = await service.importNote(identity, {
    kind: "text",
    text: "We need to hire a designer.",
  });

  assert.equal(result.status, "ANALYZED");
  assert.deepEqual(created, [{ title: "Q3 plan", content: "### Hire\n\n- [ ] Post job" }]);
});

test("keeps the original text when the analysis provider fails", async () => {
  const { notesService, created } = createNotesDouble();
  const chat = createChatDouble(new Error("OpenRouter chat request failed with status 429"));
  const service = new NoteImportService(notesService, new NoteAnalysisService(chat.chatClient));

  const result = await service.importNote(identity, {
    kind: "text",
    text: "  First line title\nBody of the document",
  });

  assert.equal(result.status, "RAW_TEXT_SAVED");
  assert.deepEqual(created, [
    { title: "First line title", content: "  First line title\nBody of the document" },
  ]);
});

test("checks board edit access before calling the model", async () => {
  const { notesService, created } = createNotesDouble({ accessDenied: true });
  const chat = createChatDouble('{"title":"x","goals":[{"title":"y","subtasks":[]}]}');
  const service = new NoteImportService(notesService, new NoteAnalysisService(chat.chatClient));

  await assert.rejects(
    service.importNote(identity, { kind: "text", text: "Sensitive content" }),
    /Board not found/
  );
  assert.equal(chat.getCalls(), 0);
  assert.equal(created.length, 0);
});

test("validates the import source at the transport boundary", () => {
  assert.throws(() => parseNoteImportSource({}), /either pasted text or a file/);
  assert.throws(
    () => parseNoteImportSource({ text: "a", fileName: "a.txt", fileBase64: "YQ==" }),
    /either pasted text or a file/
  );
  assert.throws(
    () => parseNoteImportSource({ fileName: "a.txt", fileBase64: "not base64!" }),
    /encoding is invalid/
  );
  assert.deepEqual(parseNoteImportSource({ fileName: "a.txt", fileBase64: "YQ==" }).kind, "file");
});

function chatResponse(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
}

test("retries a rate-limited chat request on the same model before succeeding", async () => {
  const requestedModels: string[] = [];
  const fetchImpl: typeof fetch = async (_input, init) => {
    requestedModels.push(JSON.parse(String(init?.body)).model);

    return requestedModels.length === 1
      ? new Response("{}", { status: 429 })
      : chatResponse('{"ok":true}');
  };
  const client = new OpenRouterChatClient("test-key", ["primary/model", "backup/model"], {
    fetchImpl,
    retryDelayMs: 0,
  });

  assert.equal(await client.complete([{ role: "user", content: "hi" }] as ChatMessage[]), '{"ok":true}');
  assert.deepEqual(requestedModels, ["primary/model", "primary/model"]);
});

test("falls back to the next chat model when the primary keeps failing", async () => {
  const requestedModels: string[] = [];
  const fetchImpl: typeof fetch = async (_input, init) => {
    const model = JSON.parse(String(init?.body)).model;
    requestedModels.push(model);

    return model === "primary/model" ? new Response("{}", { status: 429 }) : chatResponse("done");
  };
  const client = new OpenRouterChatClient("test-key", ["primary/model", "backup/model"], {
    fetchImpl,
    retryDelayMs: 0,
  });

  assert.equal(await client.complete([{ role: "user", content: "hi" }] as ChatMessage[]), "done");
  assert.deepEqual(requestedModels, ["primary/model", "primary/model", "backup/model"]);
});

test("retries malformed analysis JSON and disables model reasoning", async () => {
  const requestBodies: Array<{ model: string; reasoning?: { enabled: boolean } }> = [];
  const replies = [
    '{"title":"Plan","goals":[{"title":"Ship","subtasks":["Deploy"]]}',
    '{"title":"Plan","goals":[{"title":"Ship","subtasks":["Deploy"]}]}',
  ];
  const fetchImpl: typeof fetch = async (_input, init) => {
    requestBodies.push(JSON.parse(String(init?.body)));
    return chatResponse(replies[requestBodies.length - 1] ?? "");
  };
  const client = new OpenRouterChatClient("test-key", ["primary/model"], {
    fetchImpl,
    retryDelayMs: 0,
  });

  const analysis = await new NoteAnalysisService(client).analyzeDocument("Ship it");

  assert.deepEqual(analysis.goals, [{ title: "Ship", subtasks: ["Deploy"] }]);
  assert.equal(requestBodies.length, 2);
  assert.deepEqual(requestBodies[0].reasoning, { enabled: false });
});
