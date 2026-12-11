export type ChatMessage = {
  role: "system" | "user";
  content: string;
};

export type OpenRouterChatOptions = {
  endpoint?: string;
  timeoutMs?: number;
  maxAttempts?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
};

type ChatCompletionPayload = {
  choices?: Array<{ message?: { content?: unknown } }>;
};

class ChatRequestError extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "ChatRequestError";
    this.retryable = retryable;
  }
}

const DEFAULT_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_ATTEMPTS = 2;
const DEFAULT_RETRY_DELAY_MS = 1_000;

function isRetryableFailure(error: unknown): boolean {
  if (error instanceof ChatRequestError) {
    return error.retryable;
  }

  return error instanceof TypeError || (error instanceof Error && error.name === "AbortError");
}

function waitForRetry(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

export class OpenRouterChatClient {
  private readonly endpoint: string;
  private readonly models: string[];
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly retryDelayMs: number;
  private readonly fetchImpl: typeof fetch;

  /** Models are tried in order; the first one is primary and the rest are fallbacks. */
  constructor(
    private readonly apiKey: string,
    models: string[],
    options: OpenRouterChatOptions = {}
  ) {
    this.models = [...new Set(models.map((model) => model.trim()).filter((model) => model.length > 0))];

    if (this.models.length === 0) {
      throw new Error("At least one chat model is required");
    }

    this.endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  isConfigured(): boolean {
    return this.apiKey.trim().length > 0;
  }

  async complete(messages: ChatMessage[]): Promise<string>;
  /**
   * Parses each reply with `parseContent`; a reply that fails to parse is retried
   * and then falls back to the next model, because sampled output can be malformed.
   */
  async complete<T>(messages: ChatMessage[], parseContent: (content: string) => T): Promise<T>;
  async complete<T>(
    messages: ChatMessage[],
    parseContent?: (content: string) => T
  ): Promise<T | string> {
    if (!this.isConfigured()) {
      throw new Error("OPENROUTER_API_KEY is not configured");
    }

    let lastError: unknown = new Error("No chat model produced a response");

    for (const model of this.models) {
      for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
        try {
          const content = await this.requestCompletion(model, messages);

          if (!parseContent) {
            return content;
          }

          try {
            return parseContent(content);
          } catch (parseError) {
            const reason = parseError instanceof Error ? parseError.message : "unknown error";
            throw new ChatRequestError(`Model ${model} returned an unusable reply: ${reason}`, true);
          }
        } catch (error) {
          lastError = error;

          if (!isRetryableFailure(error) || attempt === this.maxAttempts) {
            break;
          }

          await waitForRetry(this.retryDelayMs * 2 ** (attempt - 1));
        }
      }
    }

    throw lastError;
  }

  private async requestCompletion(model: string, messages: ChatMessage[]): Promise<string> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        // Free reasoning models spend most of their budget thinking (16-60s) and
        // still emit malformed JSON; these tasks do not need chain-of-thought.
        body: JSON.stringify({ model, messages, temperature: 0.2, reasoning: { enabled: false } }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new ChatRequestError(
          `OpenRouter chat request failed with status ${response.status}`,
          response.status === 429 || response.status >= 500
        );
      }

      const payload = (await response.json()) as ChatCompletionPayload;
      const content = payload.choices?.[0]?.message?.content;

      if (typeof content !== "string" || content.trim().length === 0) {
        throw new ChatRequestError("Invalid chat completion payload from OpenRouter", false);
      }

      return content;
    } catch (error) {
      if (controller.signal.aborted) {
        throw new ChatRequestError(
          `OpenRouter chat request timed out after ${this.timeoutMs}ms`,
          true
        );
      }

      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
