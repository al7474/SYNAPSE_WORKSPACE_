import { createYoga } from "graphql-yoga";
import { Redis } from "@upstash/redis";
import { PrismaClient } from "@prisma/client";
import { env } from "./config/env.js";
import { buildSchema } from "./graphql/schema.js";
import { OpenRouterEmbeddingsService } from "./modules/embeddings/openrouter-embeddings.service.js";
import { GuestSessionService, readGuestSessionToken } from "./modules/auth/guest-session.service.js";
import type { OwnerMetadata } from "./modules/auth/auth.types.js";
import { AuthEmailService } from "./modules/auth/auth-email.service.js";
import { readAuthSessionToken } from "./modules/auth/auth-http.js";
import { AuthService } from "./modules/auth/auth.service.js";
import {
  InMemoryRateLimiter,
  UpstashRateLimiter,
  type RateLimiter,
} from "./modules/auth/rate-limit.service.js";
import { NotesService } from "./modules/notes/notes.service.js";
import { NoteOperationLimiter } from "./modules/notes/note-operation-limiter.js";
import { OpenRouterChatClient } from "./modules/note-import/openrouter-chat.client.js";
import { NoteAnalysisService } from "./modules/note-import/note-analysis.js";
import { NoteImportService } from "./modules/note-import/note-import.service.js";
import { WorkspaceAgentService } from "./modules/notes/workspace-agent.service.js";
import { WorkspaceSearchService } from "./modules/notes/workspace-search.service.js";
import { SubscriptionTicketService } from "./modules/subscriptions/subscription-ticket.service.js";
import { PostgresNotePubSub } from "./modules/subscriptions/postgres-note-pubsub.js";
import { McpOAuthService } from "./modules/mcp/oauth.service.js";
import { logger } from "./observability/logger.js";
import {
  captureException,
  flushSentry,
  initializeSentry,
} from "./observability/sentry.js";
import { startMaintenanceWorkers } from "./workers/maintenance-workers.js";
import { createBackendHttpServer } from "./http/server.js";

async function bootstrap() {
  const sentryEnabled = initializeSentry();
  logger.info("backend.starting", {
    environment: env.nodeEnvironment,
    sentryEnabled,
  });
  const db = new PrismaClient();
  await db.$connect();
  logger.info("backend.database.connected", { environment: env.nodeEnvironment });
  const rateLimiter: RateLimiter =
    env.authRateLimitStore === "upstash"
      ? new UpstashRateLimiter(
          new Redis({
            url: env.upstashRedisRestUrl,
            token: env.upstashRedisRestToken,
            enableTelemetry: false,
          })
        )
      : new InMemoryRateLimiter(env.authRateLimitMaxKeys);
  const pubSub = new PostgresNotePubSub({
    connectionString: env.databaseUrl,
    readNote: (noteId) => notesService.findNoteForEvent(noteId),
    notify: async (channel, payload) => {
      await db.$executeRaw`SELECT pg_notify(${channel}, ${payload})`;
    },
  });
  const embeddingsService = new OpenRouterEmbeddingsService(
    env.openRouterApiKey,
    env.embeddingModel,
    env.embeddingDimension,
    { endpoint: env.openRouterApiUrl }
  );
  const guestSessions = new GuestSessionService(db, env.guestSessionTtlMs);
  const authService = new AuthService(db, {
    sessionTtlMs: env.authSessionTtlMs,
    actionTokenTtlMs: env.authActionTokenTtlMs,
    bcryptCost: env.authBcryptCost,
  });
  const authEmailService = new AuthEmailService({
    provider: env.authEmailProvider,
    apiKey: env.resendApiKey,
    from: env.authEmailFrom,
    backendPublicUrl: env.authPublicUrl,
    frontendUrl: env.authFrontendUrl,
    isProduction: env.isProduction,
  });
  const notesService = new NotesService(
    db,
    embeddingsService,
    new NoteOperationLimiter(rateLimiter, env.authRateLimitEnabled)
  );
  const openRouterChatClient = new OpenRouterChatClient(
    env.openRouterApiKey,
    [env.chatModel, env.chatFallbackModel],
    { endpoint: env.openRouterChatApiUrl }
  );
  const noteImportService = new NoteImportService(
    notesService,
    new NoteAnalysisService(openRouterChatClient)
  );
  const workspaceSearchService = new WorkspaceSearchService(notesService);
  const workspaceAgentService = new WorkspaceAgentService(
    workspaceSearchService,
    openRouterChatClient
  );
  const subscriptionTickets = new SubscriptionTicketService({
    ttlMs: 45_000,
    maxPendingTickets: 10_000,
  });
  const oauthService = new McpOAuthService(db, {
    resource: env.mcpResource,
    authorizationCodeTtlMs: env.mcpAuthorizationCodeTtlMs,
    accessTokenTtlMs: env.mcpAccessTokenTtlMs,
    refreshTokenTtlMs: env.mcpRefreshTokenTtlMs,
  });

  const yoga = createYoga({
    schema: buildSchema(pubSub, subscriptionTickets),
    context: async ({ request }) => {
      const authSessionCookieValue = readAuthSessionToken(request);

      if (authSessionCookieValue) {
        const authSession = await authService.resolveSession(authSessionCookieValue);

        return {
          notesService,
          noteImportService,
          workspaceAgentService,
          workspaceSearchService,
          sessionId: authSession?.user.id ?? null,
          userEmail: authSession?.user.email ?? null,
          emailVerified: Boolean(authSession?.user.emailVerifiedAt),
          ownerMetadata: authSession
            ? { ownerKind: "user", ownerUserId: authSession.user.id }
            : { ownerKind: "legacy" },
          revalidateSession: async () =>
            Boolean(await authService.resolveSession(authSessionCookieValue)),
        };
      }

      const guestSessionCookieValue = readGuestSessionToken(request);

      if (guestSessionCookieValue) {
        const guestSession = await guestSessions.resolve(guestSessionCookieValue);
        const ownerMetadata: OwnerMetadata = guestSession
          ? { ownerKind: "guest", ownerGuestSessionId: guestSession.id }
          : { ownerKind: "legacy" };

        return {
          notesService,
          noteImportService,
          workspaceAgentService,
          workspaceSearchService,
          sessionId: guestSession?.ownerId ?? null,
          userEmail: null as string | null,
          emailVerified: false,
          ownerMetadata,
          revalidateSession: async () =>
            Boolean(await guestSessions.resolve(guestSessionCookieValue)),
        };
      }

      const ownerMetadata: OwnerMetadata = { ownerKind: "legacy" };

      return {
        notesService,
        noteImportService,
        workspaceAgentService,
        workspaceSearchService,
        sessionId: null,
        userEmail: null as string | null,
        emailVerified: false,
        ownerMetadata,
        revalidateSession: async () => false,
      };
    },
    cors: {
      origin: env.frontendOrigin,
      credentials: true,
      allowedHeaders: ["Content-Type", "X-CSRF-Token"],
    },
    graphiql: !env.isProduction,
  });

  const server = createBackendHttpServer({
    db,
    guestSessions,
    rateLimiter,
    authService,
    authEmailService,
    notesService,
    oauthService,
    yoga,
  });

  await pubSub.start();

  server.listen(env.port, () => {
    logger.info("backend.listening", {
      port: env.port,
      graphqlPath: "/graphql",
      realtimeTransport: "postgres-listen-notify",
      subscriptionTicketStore: "process-local",
    });
  });

  const stopMaintenanceWorkers = startMaintenanceWorkers({
    notesService,
    guestSessions,
    authService,
    rateLimiter,
    oauthService,
    pubSub,
    pendingReindexIntervalMs: env.pendingReindexIntervalMs,
    pendingReindexBatchSize: env.pendingReindexBatchSize,
    embeddingPendingAlertThreshold: env.embeddingPendingAlertThreshold,
    guestSessionCleanupIntervalMs: env.guestSessionCleanupIntervalMs,
    authCleanupIntervalMs: env.authCleanupIntervalMs,
  });

  let shutdownPromise: Promise<void> | null = null;
  const shutdown = (signal: string): void => {
    if (shutdownPromise) {
      return;
    }

    shutdownPromise = new Promise<void>((resolve, reject) => {
      logger.info("backend.shutdown.started", { signal });

      stopMaintenanceWorkers();

      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    })
      .then(async () => {
        await pubSub.stop();
        await db.$disconnect();
        await flushSentry();
        logger.info("backend.shutdown.completed", { signal });
      })
      .catch(async (error: unknown) => {
        logger.error("backend.shutdown.failed", { error, signal });
        captureException(error, { component: "shutdown", signal });
        await flushSentry();
        process.exitCode = 1;
      });

    void shutdownPromise;
  };

  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
}

bootstrap().catch((error) => {
  logger.error("backend.bootstrap.failed", { error });
  captureException(error, { component: "bootstrap" });
  void flushSentry().finally(() => process.exit(1));
});
