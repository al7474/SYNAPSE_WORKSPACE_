export type ChatMessage = {
  role: "system" | "user";
  content: string;
};

export type OpenRouterChatOptions = {
  endpoint?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

type ChatCompletionPayload = {
  choices?: Array<{ message?: { content?: unknown } }>;
};

const DEFAULT_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_TIMEOUT_MS = 60_000;

export class OpenRouterChatClient {
  private readonly endpoint: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    options: OpenRouterChatOptions = {}
  ) {
    this.endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  isConfigured(): boolean {
    return this.apiKey.trim().length > 0;
  }

  async complete(messages: ChatMessage[]): Promise<string> {
    if (!this.isConfigured()) {
      throw new Error("OPENROUTER_API_KEY is not configured");
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ model: this.model, messages, temperature: 0.2 }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`OpenRouter chat request failed with status ${response.status}`);
      }

      const payload = (await response.json()) as ChatCompletionPayload;
      const content = payload.choices?.[0]?.message?.content;

      if (typeof content !== "string" || content.trim().length === 0) {
        throw new Error("Invalid chat completion payload from OpenRouter");
      }

      return content;
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(`OpenRouter chat request timed out after ${this.timeoutMs}ms`);
      }

      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
