import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { PrismaClient } from "@prisma/client";
import { env } from "../config/env.js";
import type { AuthEmailService } from "../modules/auth/auth-email.service.js";
import { AUTH_PATHS, handleAuthRequest } from "../modules/auth/auth-http.js";
import type { AuthService } from "../modules/auth/auth.service.js";
import { clearGuestSessionCookie, GuestSessionService, readGuestSessionToken, serializeGuestSessionCookie } from "../modules/auth/guest-session.service.js";
import { CSRF_HEADER_NAME, isCsrfTokenValid } from "../modules/auth/csrf.service.js";
import { createRateLimitKey, type RateLimitDecision, type RateLimiter } from "../modules/auth/rate-limit.service.js";
import type { NotesService } from "../modules/notes/notes.service.js";
import type { McpOAuthService } from "../modules/mcp/oauth.service.js";
import { MCP_OAUTH_PATHS, handleMcpOAuthRequest } from "../modules/mcp/oauth-http.js";
import { MCP_HTTP_PATH, handleMcpRequest } from "../modules/mcp/mcp-http.js";
import { createRequestId, getRequestPath, logger } from "../observability/logger.js";
import { captureException, captureMessage } from "../observability/sentry.js";

const GUEST_SESSION_PATH = "/auth/guest-session";
const AUTH_PATH_SET = new Set<string>(Object.values(AUTH_PATHS));
const MCP_OAUTH_PATH_SET = new Set<string>(Object.values(MCP_OAUTH_PATHS));
const HEALTH_PATH = "/healthz";
const READINESS_PATH = "/readyz";

function setAuthCorsHeaders(request: Request, response: ServerResponse): void {
  const requestOrigin = request.headers.get("origin");

  if (!requestOrigin || requestOrigin === env.frontendOrigin) {
    response.setHeader("Access-Control-Allow-Origin", env.frontendOrigin);
    response.setHeader("Access-Control-Allow-Credentials", "true");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token");
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    response.setHeader("Vary", "Origin");
  }
}

function hasTrustedOrigin(request: Request, expectedOrigin: string): boolean {
  const requestOrigin = request.headers.get("origin");

  if (requestOrigin) {
    return requestOrigin === expectedOrigin;
  }

  const referer = request.headers.get("referer");

  if (!referer) {
    return false;
  }

  try {
    return new URL(referer).origin === expectedOrigin;
  } catch {
    return false;
  }
}

function sendJson(response: ServerResponse, statusCode: number, payload: unknown): void {
  response.statusCode = statusCode;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Pragma", "no-cache");
  response.setHeader("Expires", "0");
  response.end(JSON.stringify(payload));
}

function sendHealthResponse(
  response: ServerResponse,
  statusCode: number,
  payload: { status: string }
): void {
  response.statusCode = statusCode;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.end(JSON.stringify(payload));
}

function setSecurityHeaders(response: ServerResponse, isProduction: boolean): void {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Pragma", "no-cache");
  response.setHeader("Expires", "0");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "no-referrer");

  if (isProduction) {
    response.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }
}

function getClientIp(request: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const forwardedFor = request.headers["x-forwarded-for"];

    if (typeof forwardedFor === "string" && forwardedFor.trim()) {
      // The trusted proxy appends the address it received. Earlier entries are client-controlled.
      const hops = forwardedFor.split(",").map((hop) => hop.trim()).filter(Boolean);
      return hops[hops.length - 1];
    }
  }

  return request.socket.remoteAddress || "unknown";
}

function observeRequest(
  request: IncomingMessage,
  response: ServerResponse,
  requestId: string,
  requestPath: string
): void {
  const startedAt = Date.now();
  let completed = false;

  const complete = (termination: "finish" | "close"): void => {
    if (completed) {
      return;
    }

    completed = true;
    const status = response.statusCode || 500;
    const fields = {
      requestId,
      method: request.method || "UNKNOWN",
      path: requestPath,
      status,
      durationMs: Date.now() - startedAt,
      termination,
      stream: String(response.getHeader("content-type") || "").startsWith("text/event-stream"),
    };

    if (status >= 500) {
      logger.error("http.request.5xx", fields);
      captureMessage("http.request.5xx", "error", fields);

      if (requestPath === READINESS_PATH) {
        logger.error("backend.not_ready", fields);
        captureMessage("backend.not_ready", "error", fields);
      }
      return;
    }

    if (status >= 400) {
      logger.warn("http.request.completed", fields);
      return;
    }

    logger.info("http.request.completed", fields);
  };

  response.once("finish", () => complete("finish"));
  response.once("close", () => complete("close"));
}

async function handleGuestSessionRequest(
  request: Request,
  response: ServerResponse,
  dependencies: {
    guestSessions: GuestSessionService;
    rateLimiter: RateLimiter;
    rateLimitEnabled: boolean;
    clientIp: string;
    csrfEnabled: boolean;
    isProduction: boolean;
    frontendOrigin: string;
  }
): Promise<void> {
  setAuthCorsHeaders(request, response);

  if (request.method === "OPTIONS") {
    response.statusCode = 204;
    response.end();
    return;
  }

  const guestSessionCookieValue = readGuestSessionToken(request);

  if (
    dependencies.isProduction &&
    request.method !== "GET" &&
    request.method !== "HEAD" &&
    !hasTrustedOrigin(request, dependencies.frontendOrigin)
  ) {
    sendJson(response, 403, { error: "Request origin is not allowed" });
    return;
  }

  if (
    dependencies.csrfEnabled &&
    request.method !== "GET" &&
    request.method !== "HEAD" &&
    !isCsrfTokenValid(request.headers.get("cookie"), request.headers.get(CSRF_HEADER_NAME))
  ) {
    sendJson(response, 403, { error: "Invalid CSRF token" });
    return;
  }

  if (request.method === "GET") {
    const session = guestSessionCookieValue
      ? await dependencies.guestSessions.resolve(guestSessionCookieValue)
      : null;

    if (!session) {
      sendJson(response, 401, { error: "No active demo session" });
      return;
    }

    sendJson(response, 200, {
      sessionId: session.ownerId,
      sessionMode: "guest",
      userEmail: null,
      expiresAt: session.expiresAt.toISOString(),
    });
    return;
  }

  if (request.method === "POST") {
    if (dependencies.rateLimitEnabled) {
      let decision: RateLimitDecision;

      try {
        decision = await dependencies.rateLimiter.check(
          createRateLimitKey("auth:guest-session:ip", dependencies.clientIp),
          20,
          60 * 60 * 1000
        );
      } catch (error) {
        logger.error("auth.guest_session.rate_limiter_unavailable", { error });
        captureException(error, { component: "guest_session_rate_limiter" });
        sendJson(response, 503, { error: "Authentication service temporarily unavailable" });
        return;
      }

      if (!decision.allowed) {
        response.setHeader("Retry-After", String(decision.retryAfterSeconds));
        sendJson(response, 429, { error: "Too many requests. Please try again later." });
        return;
      }
    }

    const session = await dependencies.guestSessions.createOrReuse(guestSessionCookieValue);
    const maxAgeSeconds = Math.max(1, Math.floor((session.expiresAt.getTime() - Date.now()) / 1000));

    response.setHeader(
      "Set-Cookie",
      serializeGuestSessionCookie(session.token, maxAgeSeconds, env.isProduction)
    );
    sendJson(response, 201, {
      sessionId: session.ownerId,
      sessionMode: "guest",
      userEmail: null,
      expiresAt: session.expiresAt.toISOString(),
    });
    return;
  }

  if (request.method === "DELETE") {
    if (guestSessionCookieValue) {
      await dependencies.guestSessions.revoke(guestSessionCookieValue);
    }

    response.setHeader("Set-Cookie", clearGuestSessionCookie(env.isProduction));
    sendJson(response, 200, { deleted: true });
    return;
  }

  response.setHeader("Allow", "GET, POST, DELETE, OPTIONS");
  sendJson(response, 405, { error: "Method not allowed" });
}

type GraphQLRequestHandler = (request: IncomingMessage, response: ServerResponse) => void;

export type BackendHttpServerOptions = {
  db: PrismaClient;
  guestSessions: GuestSessionService;
  rateLimiter: RateLimiter;
  authService: AuthService;
  authEmailService: AuthEmailService;
  notesService: NotesService;
  oauthService: McpOAuthService;
  yoga: GraphQLRequestHandler;
};

export function createBackendHttpServer(options: BackendHttpServerOptions): Server {
  const {
    db,
    guestSessions,
    rateLimiter,
    authService,
    authEmailService,
    notesService,
    oauthService,
    yoga,
  } = options;
  const server = createServer((request, response) => {
    const requestId = createRequestId();
    const requestPath = getRequestPath(request.url);
    response.setHeader("X-Request-ID", requestId);
    observeRequest(request, response, requestId, requestPath);
    setSecurityHeaders(response, env.isProduction);
    const requestUrl = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);

    if (requestUrl.pathname === HEALTH_PATH) {
      const webRequest = new Request(
        `http://${request.headers.host || "localhost"}${request.url || "/"}`,
        { method: request.method, headers: request.headers as HeadersInit }
      );
      setAuthCorsHeaders(webRequest, response);

      if (request.method !== "GET" && request.method !== "HEAD") {
        response.setHeader("Allow", "GET, HEAD");
        sendHealthResponse(response, 405, { status: "method_not_allowed" });
        return;
      }

      sendHealthResponse(response, 200, { status: "ok" });
      return;
    }

    if (requestUrl.pathname === READINESS_PATH) {
      const webRequest = new Request(
        `http://${request.headers.host || "localhost"}${request.url || "/"}`,
        { method: request.method, headers: request.headers as HeadersInit }
      );
      setAuthCorsHeaders(webRequest, response);

      if (request.method !== "GET" && request.method !== "HEAD") {
        response.setHeader("Allow", "GET, HEAD");
        sendHealthResponse(response, 405, { status: "method_not_allowed" });
        return;
      }

      void db.$queryRaw`SELECT 1`
        .then(() => sendHealthResponse(response, 200, { status: "ready" }))
        .catch((error: unknown) => {
          logger.error("backend.readiness.query_failed", { error, requestId });
          captureException(error, { component: "readiness", requestId });

          if (!response.headersSent) {
            sendHealthResponse(response, 503, { status: "not_ready" });
          }
        });
      return;
    }

    if (requestUrl.pathname === GUEST_SESSION_PATH || AUTH_PATH_SET.has(requestUrl.pathname)) {
      const requestInit: RequestInit & { duplex?: "half" } = {
        method: request.method,
        headers: request.headers as HeadersInit,
      };

      if (request.method !== "GET" && request.method !== "HEAD") {
        requestInit.body = request as unknown as BodyInit;
        requestInit.duplex = "half";
      }

      const webRequest = new Request(
        `http://${request.headers.host || "localhost"}${request.url || "/"}`,
        requestInit
      );

      setAuthCorsHeaders(webRequest, response);

      if (request.method === "OPTIONS") {
        response.statusCode = 204;
        response.end();
        return;
      }

      if (
        env.isProduction &&
        webRequest.method !== "GET" &&
        webRequest.method !== "HEAD" &&
        !hasTrustedOrigin(webRequest, env.frontendOrigin)
      ) {
        sendJson(response, 403, { error: "Request origin is not allowed" });
        return;
      }

      const handler = requestUrl.pathname === GUEST_SESSION_PATH
        ? handleGuestSessionRequest(webRequest, response, {
            guestSessions,
            rateLimiter,
            rateLimitEnabled: env.authRateLimitEnabled,
            clientIp: getClientIp(request, env.trustProxy),
            csrfEnabled: env.authCsrfEnabled,
            isProduction: env.isProduction,
            frontendOrigin: env.frontendOrigin,
          })
        : handleAuthRequest(webRequest, response, {
            authService,
            emailService: authEmailService,
            isProduction: env.isProduction,
            rateLimiter,
            rateLimitEnabled: env.authRateLimitEnabled,
            clientIp: getClientIp(request, env.trustProxy),
            maxBodyBytes: env.authBodyMaxBytes,
            csrfEnabled: env.authCsrfEnabled,
          });

      void handler.catch((error) => {
        logger.error("auth.request.handler_failed", {
          error,
          requestId,
          path: requestPath,
        });
        captureException(error, { component: "auth_request_handler", requestId });

        if (!response.headersSent) {
          sendJson(response, 500, { error: "Guest session request failed" });
        } else {
          response.end();
        }
      });
      return;
    }

    if (
      env.mcpEnabled &&
      (requestUrl.pathname === MCP_HTTP_PATH || MCP_OAUTH_PATH_SET.has(requestUrl.pathname))
    ) {
      const requestInit: RequestInit & { duplex?: "half" } = {
        method: request.method,
        headers: request.headers as HeadersInit,
      };

      if (request.method !== "GET" && request.method !== "HEAD") {
        requestInit.body = request as unknown as BodyInit;
        requestInit.duplex = "half";
      }

      const webRequest = new Request(
        `http://${request.headers.host || "localhost"}${request.url || "/"}`,
        requestInit
      );

      const handler =
        requestUrl.pathname === MCP_HTTP_PATH
          ? handleMcpRequest(webRequest, response, {
              notesService,
              oauthService,
              publicUrl: env.authPublicUrl,
            })
          : handleMcpOAuthRequest(webRequest, response, {
              oauthService,
              authService,
              isProduction: env.isProduction,
              rateLimiter,
              rateLimitEnabled: env.authRateLimitEnabled,
              clientIp: getClientIp(request, env.trustProxy),
              maxBodyBytes: env.authBodyMaxBytes,
              publicUrl: env.authPublicUrl,
              resource: env.mcpResource,
            });

      void handler.catch((error) => {
        logger.error("mcp.request.handler_failed", { error, requestId, path: requestPath });
        captureException(error, { component: "mcp_request_handler", requestId });

        if (!response.headersSent) {
          sendJson(response, 500, { error: "MCP request failed" });
        } else {
          response.end();
        }
      });
      return;
    }

    if (
      env.isProduction &&
      request.method === "POST" &&
      !hasTrustedOrigin(
        new Request(`http://${request.headers.host || "localhost"}${request.url || "/"}`, {
          method: "POST",
          headers: request.headers as HeadersInit,
        }),
        env.frontendOrigin
      )
    ) {
      sendJson(response, 403, { error: "Request origin is not allowed" });
      return;
    }

    if (
      env.authCsrfEnabled &&
      request.method === "POST"
    ) {
      const csrfHeader = request.headers[CSRF_HEADER_NAME];
      const csrfHeaderValue = Array.isArray(csrfHeader) ? csrfHeader[0] : csrfHeader;

      if (!isCsrfTokenValid(request.headers.cookie, csrfHeaderValue)) {
        sendJson(response, 403, { error: "Invalid CSRF token" });
        return;
      }
    }

    try {
      if (request.method === "POST") {
        // Length must be declared so the body size can be bounded before GraphQL parsing reads it.
        const declaredLength = request.headers["content-length"];

        if (!declaredLength) {
          sendJson(response, 411, { error: "Content-Length header is required" });
          return;
        }

        if (Number(declaredLength) > env.graphqlBodyMaxBytes) {
          sendJson(response, 413, { error: "Request body is too large" });
          return;
        }
      }

      yoga(request, response);
    } catch (error: unknown) {
      logger.error("graphql.request.failed", { error, requestId });
      captureException(error, { component: "graphql", requestId });

      if (!response.headersSent) {
        sendJson(response, 500, { error: "GraphQL request failed" });
      } else {
        response.end();
      }
    }
  });

  return server;
}
