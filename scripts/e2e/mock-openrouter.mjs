import { createServer } from "node:http";

const port = Number(process.env.OPENROUTER_MOCK_PORT || 4010);
const dimension = 1024;

function hashToken(token) {
  let hash = 2166136261;

  for (const character of token) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

function createEmbedding(input) {
  const vector = Array.from({ length: dimension }, () => 0);
  const tokens = input.toLowerCase().match(/[a-z0-9]+/g) || [];

  for (const token of tokens) {
    vector[hashToken(token) % dimension] += 1;
  }

  if (tokens.length === 0) {
    vector[0] = 1;
  }

  return vector;
}

function sendJson(response, statusCode, payload) {
  response.statusCode = statusCode;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.end(JSON.stringify(payload));
}

/** Returns deterministic JSON replies for the workspace assistant prompts; other chat prompts fail fast with a non-retryable 400. */
function createChatReply(messages) {
  const systemPrompt = messages.find((message) => message.role === "system")?.content ?? "";
  const userPrompt = messages.find((message) => message.role === "user")?.content ?? "";

  if (systemPrompt.startsWith("You plan searches")) {
    const question = /Latest question: (.*)/.exec(userPrompt)?.[1] ?? "";
    return { queries: [question.replace(/[?!.]+$/, "").trim() || "notes"] };
  }

  if (systemPrompt.startsWith("You are the Synapse workspace assistant")) {
    const firstNote = /<note number="1" project="[^"]*">\n# (.*)/.exec(userPrompt);
    const firstProjectId = /<project id="([^"]+)"/.exec(userPrompt)?.[1] ?? null;

    return firstNote
      ? {
          answer: `Mock assistant answer: the most related note is ${firstNote[1]} [1].`,
          citedSources: [1],
          recommendedProjectId: firstProjectId,
        }
      : { answer: "Mock assistant answer: no related notes.", citedSources: [], recommendedProjectId: firstProjectId };
  }

  return null;
}

function readBody(request, onBody) {
  const chunks = [];

  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => onBody(Buffer.concat(chunks).toString("utf8")));
}

const server = createServer((request, response) => {
  if (request.method === "GET" && request.url === "/healthz") {
    sendJson(response, 200, { status: "ok" });
    return;
  }

  if (request.method === "POST" && request.url === "/v1/embeddings") {
    readBody(request, (body) => {
      try {
        const payload = JSON.parse(body);
        const input = typeof payload.input === "string" ? payload.input : "";
        sendJson(response, 200, { data: [{ embedding: createEmbedding(input) }] });
      } catch {
        sendJson(response, 400, { error: "Invalid JSON payload" });
      }
    });
    return;
  }

  if (request.method === "POST" && request.url === "/v1/chat/completions") {
    readBody(request, (body) => {
      try {
        const payload = JSON.parse(body);
        const reply = createChatReply(Array.isArray(payload.messages) ? payload.messages : []);

        if (!reply) {
          sendJson(response, 400, { error: "Chat prompt is not mocked" });
          return;
        }

        sendJson(response, 200, { choices: [{ message: { content: JSON.stringify(reply) } }] });
      } catch {
        sendJson(response, 400, { error: "Invalid JSON payload" });
      }
    });
    return;
  }

  sendJson(response, 404, { error: "Not found" });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`OpenRouter mock running on http://127.0.0.1:${port}`);
});

function closeServer() {
  server.close(() => process.exit(0));
}

process.once("SIGTERM", closeServer);
process.once("SIGINT", closeServer);