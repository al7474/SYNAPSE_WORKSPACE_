import type { AuthService } from "../modules/auth/auth.service.js";
import type { GuestSessionService } from "../modules/auth/guest-session.service.js";
import type { McpOAuthService } from "../modules/mcp/oauth.service.js";
import type { NotesService } from "../modules/notes/notes.service.js";
import type { NotePubSub } from "../graphql/schema.js";
import type { RateLimiter } from "../modules/auth/rate-limit.service.js";
import { captureException, captureMessage } from "../observability/sentry.js";
import { logger } from "../observability/logger.js";

type MaintenanceWorkerOptions = {
  notesService: NotesService;
  guestSessions: GuestSessionService;
  authService: AuthService;
  rateLimiter: RateLimiter;
  oauthService: McpOAuthService;
  pubSub: Pick<NotePubSub, "publish">;
  pendingReindexIntervalMs: number;
  pendingReindexBatchSize: number;
  embeddingPendingAlertThreshold: number;
  guestSessionCleanupIntervalMs: number;
  authCleanupIntervalMs: number;
};

function isDatabaseAuthenticationError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "28P01"
  );
}

export function startMaintenanceWorkers(options: MaintenanceWorkerOptions): () => void {
  const intervals = new Set<NodeJS.Timeout>();

  if (options.pendingReindexIntervalMs > 0) {
    let pendingEmbeddingAlertActive = false;
    let running = false;
    const intervalId = setInterval(async () => {
      if (running) {
        return;
      }

      running = true;

      try {
        const pendingCount = await options.notesService.countPendingEmbeddings();

        if (pendingCount >= options.embeddingPendingAlertThreshold) {
          if (!pendingEmbeddingAlertActive) {
            pendingEmbeddingAlertActive = true;
            logger.warn("embeddings.pending_backlog", {
              pendingCount,
              threshold: options.embeddingPendingAlertThreshold,
            });
            captureMessage("embeddings.pending_backlog", "warning", {
              pendingCount,
              threshold: options.embeddingPendingAlertThreshold,
            });
          }
        } else if (pendingEmbeddingAlertActive) {
          pendingEmbeddingAlertActive = false;
          logger.info("embeddings.pending_backlog_resolved", { pendingCount });
        }

        const updatedNotes = await options.notesService.reindexPendingEmbeddings(
          options.pendingReindexBatchSize
        );

        if (updatedNotes.length > 0) {
          logger.info("embeddings.reindex.completed", {
            updatedCount: updatedNotes.length,
            pendingCount,
          });
        }

        for (const note of updatedNotes) {
          await options.pubSub.publish("NOTE_UPDATED", note);
        }
      } catch (error) {
        if (isDatabaseAuthenticationError(error)) {
          clearInterval(intervalId);
          intervals.delete(intervalId);
          logger.error("embeddings.reindex.disabled", {
            error,
            reason: "database_authentication_failed",
          });
          captureException(error, {
            component: "embeddings_worker",
            reason: "database_authentication_failed",
          });
        } else {
          logger.error("embeddings.reindex.failed", { error });
          captureException(error, { component: "embeddings_worker" });
        }
      } finally {
        running = false;
      }
    }, options.pendingReindexIntervalMs);

    intervals.add(intervalId);
  }

  if (options.guestSessionCleanupIntervalMs > 0) {
    let running = false;
    const intervalId = setInterval(async () => {
      if (running) {
        return;
      }

      running = true;

      try {
        await options.guestSessions.purgeExpired();
      } catch (error) {
        logger.error("auth.guest_session.cleanup_failed", { error });
        captureException(error, { component: "guest_session_cleanup" });
      } finally {
        running = false;
      }
    }, options.guestSessionCleanupIntervalMs);

    intervals.add(intervalId);
    intervalId.unref();
  }

  if (options.authCleanupIntervalMs > 0) {
    let running = false;
    const intervalId = setInterval(async () => {
      if (running) {
        return;
      }

      running = true;

      try {
        await options.authService.purgeExpired();
        await options.rateLimiter.purgeExpired();
        await options.oauthService.purgeExpired();
      } catch (error) {
        logger.error("auth.cleanup_failed", { error });
        captureException(error, { component: "auth_cleanup" });
      } finally {
        running = false;
      }
    }, options.authCleanupIntervalMs);

    intervals.add(intervalId);
    intervalId.unref();
  }

  return () => {
    for (const intervalId of intervals) {
      clearInterval(intervalId);
    }

    intervals.clear();
  };
}
