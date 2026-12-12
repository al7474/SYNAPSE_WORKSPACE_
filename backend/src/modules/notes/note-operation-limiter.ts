import { createRateLimitKey, type RateLimiter } from "../auth/rate-limit.service.js";
import { NoteRateLimitError } from "./notes.validation.js";

export type ProtectedNoteOperation = "createNote" | "updateNote" | "semanticSearch" | "workspaceAgent" | "importNote";

const TEN_MINUTES_MS = 10 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;

/** Per-owner budgets for operations that call paid embedding or chat models or parse large files. */
const OPERATION_LIMITS: Record<ProtectedNoteOperation, { limit: number; windowMs: number }> = {
  createNote: { limit: 120, windowMs: TEN_MINUTES_MS },
  updateNote: { limit: 600, windowMs: TEN_MINUTES_MS },
  semanticSearch: { limit: 60, windowMs: TEN_MINUTES_MS },
  workspaceAgent: { limit: 20, windowMs: ONE_HOUR_MS },
  importNote: { limit: 10, windowMs: ONE_HOUR_MS },
};

export class NoteOperationLimiter {
  constructor(
    private readonly rateLimiter: RateLimiter,
    private readonly enabled: boolean
  ) {}

  async assertAllowed(operation: ProtectedNoteOperation, ownerKey: string): Promise<void> {
    if (!this.enabled) {
      return;
    }

    const { limit, windowMs } = OPERATION_LIMITS[operation];
    const decision = await this.rateLimiter.check(
      createRateLimitKey(`notes:${operation}`, ownerKey),
      limit,
      windowMs
    );

    if (!decision.allowed) {
      throw new NoteRateLimitError(decision.retryAfterSeconds);
    }
  }
}
