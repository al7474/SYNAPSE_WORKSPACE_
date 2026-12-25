# Synapse Monorepo Baseline

## Data contract (frozen)

- Embedding dimension: `1024`
- Notes table: `notes`
- Columns required by contract:
  - `embedding VECTOR(1024)`
  - `embedding_pending BOOLEAN NOT NULL DEFAULT FALSE`
  - `owner_id TEXT NOT NULL`
- The embedded text is the note title, a blank line, and then the note content (`title\n\ncontent`), capped at 8000 characters so long notes stay within the embedding model's input limit. Creating a note, or changing its title or content, marks it `embedding_pending = true` and saves immediately; the embedding is generated in the background and replaces the vector only when it still matches the saved title and content. If regeneration fails, the note keeps its previous embedding, stays `embedding_pending = true`, and remains searchable with that previous vector until the reindex worker replaces it.
- Notes are ordered by `sort_order`. A new note takes the lowest value minus one, so existing notes are not renumbered. The HNSW cosine index `idx_notes_embedding_hnsw` is managed in SQL because Prisma cannot declare indexes on `vector` columns.
- Note titles are limited to 500 characters and content to 120,000 characters. Search queries are limited to 1,000 characters.

Prisma schema: `backend/prisma/schema.prisma`.

The production migration history lives in `backend/prisma/migrations/`. The initial migration creates
the complete schema, enables `pgvector`, and keeps the `vector(1024)` embedding contract. Prisma Client
handles normal database access; parameterized raw Prisma queries are reserved for pgvector writes and
similarity search because Prisma cannot expose `Unsupported("vector(1024)")` fields in the generated API.

## Monorepo structure

- `backend/`: GraphQL API and service layer.
- `frontend/`: Next.js App Router UI.
- `scripts/smoke/`: infrastructure and resilience smoke tests.

## Frontend module boundaries

- `frontend/app/page.tsx`: composition root. It selects the loading, authentication, or workspace experience and wires hooks to components.
- `frontend/hooks/use-auth-session.ts`: browser session hydration, guest access, sign-in, registration, and logout state.
- `frontend/hooks/use-boards.ts`: board loading, selection, permissions, deletion, and composition of the sharing hooks.
- `frontend/hooks/use-board-sharing.ts`: share links and collaborator access for boards.
- `frontend/hooks/use-board-action-dialog.ts`: confirmation dialog state shared by board create, delete, and sharing actions.
- `frontend/hooks/use-notes.ts`: note loading, selection, filtering, creation, deletion, and feature-state orchestration.
- `frontend/hooks/use-note-draft.ts`: editor draft state, server-version adoption that keeps unsaved edits, and conflict reload.
- `frontend/hooks/use-note-autosave.ts`: debounced note writes and save status.
- `frontend/hooks/use-workspace-agent.ts`: workspace assistant conversation, follow-up history, retries, and protection against answers from a reset conversation.
- `frontend/hooks/use-note-subscriptions.ts`: board-scoped realtime note updates and deletions.
- `frontend/hooks/use-note-reordering.ts`: pointer and keyboard reorder behavior plus layout animation.
- `frontend/lib/note-progress.ts`: preserves mixed BlockNote Markdown and derives completion from checklist items, using a preceding H3 as the title for an otherwise empty item.
- `frontend/hooks/use-toasts.ts`: transient notification state and cleanup.
- `frontend/lib/graphql-client.ts`: cookie-authenticated GraphQL transport, CSRF handling, share-link ticket requests, and subscription URL construction.
- `frontend/lib/notes-api.ts`, `frontend/lib/boards-api.ts`, and `frontend/lib/workspace-agent-api.ts`: typed feature GraphQL operations used by hooks.
- `frontend/lib/note-subscription.ts`: opens note subscriptions and reopens share-link streams with a fresh ticket.
- `frontend/lib/session.ts`: guest and account session API calls; account identity is never persisted in local storage.
- `frontend/components/auth/`: authentication and session-loading views.
- `frontend/components/workspace/`: workspace shell, navigation, note grid and card, editor, dialogs, and notifications.
- `frontend/types/workspace.ts`: shared domain contracts for boards, notes, sessions, and toasts.

Keep GraphQL operations in typed feature API modules and browser persistence in hooks or `lib/` modules. Hooks coordinate focused feature workflows; components receive data and callbacks through typed props, and the page remains a composition layer rather than a feature implementation. BlockNote Markdown is the source of truth for goal subtasks and completion; preserve other Markdown blocks when parsing it.

## Backend module boundaries

- `backend/src/index.ts`: process composition, dependency wiring, HTTP server lifecycle, and graceful shutdown.
- `backend/src/http/server.ts`: Node HTTP routing, security headers, health/readiness endpoints, and transport delegation.
- `backend/src/graphql/schema.ts`: GraphQL schema, thin argument-to-service resolver mapping, and subscription authorization/event publishing.
- `backend/src/modules/auth/`, `notes/`, `embeddings/`, `subscriptions/`, and `mcp/`: feature-specific transport handlers, domain services, and types. Keep authorization and business rules in services so GraphQL and MCP share them.
- `backend/src/workers/maintenance-workers.ts`: scheduled embedding reindexing and expiration cleanup, with an explicit stop function for application shutdown.
- `backend/prisma/schema.prisma` and `backend/prisma/migrations/`: database contract and versioned schema/data changes.

Keep the process entry point focused on composition rather than implementing domain behavior. Keep HTTP and GraphQL boundaries responsible for parsing and validating requests, then delegate domain decisions to typed services. Use Prisma Client directly in feature services; keep raw parameterized Prisma SQL limited to pgvector operations Prisma cannot represent.

### Workspace assistant

- The bar at the top of the workspace is the only workspace-wide search. It sends questions to `askWorkspaceAgent`, implemented by the read-only `backend/src/modules/notes/workspace-agent.service.ts`. The service plans up to three standalone search queries from the question and recent conversation (falling back to the raw question) and asks the OpenRouter chat models for an answer that cites the numbered notes as `[n]`. Invalid citations are removed, and a recommended project is accepted only when it is one of the returned projects. If the chat models fail, the related notes and projects are still returned with `answer: null`; when nothing is found, the answer model is not called.
- `WorkspaceSearchService.searchMany` runs the planned queries over every board the caller can access, plus the board of an active share link. It embeds each query, runs pgvector queries across the authorized boards, merges notes by their best score, and ranks projects (boards) by the best of their name match and their related notes. Each project result includes goal progress derived with `backend/src/modules/notes/goal-progress.ts`, which mirrors `frontend/lib/note-progress.ts`.
- If every query embedding fails, the search returns name-matched projects only and sets `semanticSearchAvailable` to `false` so the UI can explain the degraded result.
- The board-scoped `semanticSearch` query remains for the MCP server and smoke scripts.

## Local infrastructure commands

- `pnpm db:up`: start PostgreSQL + pgvector via `compose.yaml`.
- `pnpm db:migrate`: apply committed Prisma migrations with `prisma migrate deploy`.
- `pnpm db:migrate:dev`: create/apply a development migration after changing `schema.prisma`.
- `pnpm db:reset`: reset the local database, apply Prisma migrations, and run the configured seed.
- `pnpm db:seed`: run the Prisma demo seed. It creates a verified demo account from `DEMO_USER_EMAIL` and `DEMO_USER_PASSWORD` in `backend/.env` and gives it the demo board with sample notes. The seed is skipped when both variables are unset and refused when `NODE_ENV=production`.
- `pnpm db:down`: stop local database.
- `pnpm smoke:auth`: exercise the HTTP account session flow.
- `pnpm smoke:auth:tokens`: exercise bcrypt and one-time token lifecycle rules.

## Ownership and route protection

- Demo sessions are created by the backend and identified by an opaque `HttpOnly` cookie.
- The backend resolves the demo owner from `guest_sessions` before GraphQL operations run.
- Account sessions are created by the backend, stored as SHA-256 token hashes, and identified by a separate opaque `HttpOnly` cookie.
- Authentication uses revocable, database-backed opaque sessions rather than JWTs. This keeps logout, password-reset invalidation, and account-wide session revocation immediate. Registration does not auto-create a session and always returns a generic response to avoid email enumeration.
- Account passwords are stored with bcrypt; raw passwords and session tokens are never stored in PostgreSQL.
- Account email verification and password recovery use expiring, single-use action tokens whose hashes are stored in PostgreSQL.
- Verification and password-reset links carry their action token only in the URL fragment (`#token=...`), and the frontend removes it before submitting the token to the backend. Query-string tokens are not accepted.
- Email verification is currently informational and does not restrict account features. Unverified account sessions can use private boards, notes, autosave, search, sharing, and collaborator management. Guest sessions are unaffected by account verification.
- Backend resolvers use typed ownership (`owner_kind` plus `owner_user_id` or `owner_guest_session_id`) for account and guest authorization. The textual `owner_id` remains a compatibility field.

### Board sharing and authorization

- Every board and note resolver requires a validated account or guest session and checks ownership, collaborator permission, or share-link permission in the backend.
- Temporarily, collaborator email authorization uses the authenticated account email for both verified and unverified accounts. Browser-provided identity headers are not trusted.
- Share links use 32 cryptographically random bytes (256 bits), encoded as base64url. PostgreSQL stores only the SHA-256 token hash in `share_token_hash`.
- The raw token is returned only by `createShareLink`. Generating a new link replaces the stored hash and invalidates the previous link. Owners can revoke a link, which clears the hash.
- Share links support `view` and `edit`. Read operations accept either permission; note writes require `edit` and are checked again for every request.
- Browser share URLs place the token in the URL fragment (`#share=...`) rather than the query string. The frontend removes the consumed fragment after successful access and keeps raw tokens out of ordinary board payloads and persistent browser history where possible.
- Realtime subscriptions revalidate the session and board permission before opening and before delivering each matching event. Revoking a session or share link therefore stops future events on an existing subscription.
- Account-session subscriptions authenticate with the `HttpOnly` session cookie. `EventSource` sends it with `withCredentials`, so these subscriptions need no ticket and no share token.
- Share-link subscriptions use a subscription ticket, because `EventSource` cannot send headers. `createSubscriptionTicket` requires a session and a valid share token (sent in the POST body, never in a URL) and returns a 256-bit random ticket that is valid for 45 seconds and can be redeemed once.
- The backend stores only the SHA-256 hash of each ticket, in process memory. A ticket is bound to one board and one event type, and the first redemption attempt consumes it whether or not it matches.
- The subscription URL carries the board id and the ticket, never the share token. Note events are fanned out across backend instances through PostgreSQL `LISTEN/NOTIFY` (`PostgresNotePubSub`), which needs a direct, session-level database connection; transaction-mode poolers do not deliver notifications. Subscription tickets still live in process memory, so share-link streams require sticky routing or a single replica until tickets move to shared storage.
- A share-link subscription re-checks both the session that issued the ticket and the link's current token hash before every event. Revoking or replacing the link ends the stream, and the browser opens a new stream with a fresh ticket only if the link is still valid.

## Security guardrails

### Email delivery

- `AUTH_EMAIL_PROVIDER=console` is the local-development default. It logs verification and password-reset links without contacting an external service.
- Production should use `AUTH_EMAIL_PROVIDER=resend` with `RESEND_API_KEY` and a verified `AUTH_EMAIL_FROM` sender.
- The next public email rollout will require Resend domain verification and unrestricted delivery. Test-mode Resend accounts may only deliver to the account owner's approved addresses and must not be considered production-ready.
- Verification delivery is account-specific and has no recipient allowlist in the application. The registered user's address is resolved from the backend account record, while Resend controls remain in deployment configuration.
- Resend or SMTP is only the delivery transport. Token generation, hashing, expiry, single-use consumption, password hashing, and session revocation remain backend responsibilities.

### HTTP authentication controls

- Authentication, guest-session, and GraphQL mutation requests require the double-submit CSRF token from `GET /auth/csrf` in the `X-CSRF-Token` header and `synapse_csrf_token` cookie. The cookie lasts seven days and the frontend refreshes the token once after a 403, so an expired token does not block writes. The CSRF cookie is intentionally readable by the frontend; the account and guest session cookies remain `HttpOnly`.
- Mutating requests are checked against `FRONTEND_ORIGIN` in production, and authentication responses use `no-store` plus restrictive security headers. Configure `TRUST_PROXY=true` only when a trusted reverse proxy appends the client address to `X-Forwarded-For`; the backend uses the last entry, which the proxy controls, and ignores client-supplied earlier entries.
- `POST /graphql` must declare `Content-Length`, and bodies larger than `GRAPHQL_BODY_MAX_BYTES` (8 MiB by default) are rejected before parsing.
- Costly note operations (create, update, semantic search, workspace assistant questions, document imports) have per-owner budgets. Exceeded budgets return the GraphQL error code `RATE_LIMITED`.
- Note writes use optimistic concurrency. `updateNote` accepts `expectedUpdatedAt`; when the note changed since, the server returns `NOTE_CONFLICT` and the client keeps the local text until the user chooses to load the latest version or overwrite it. Invalid lengths return `NOTE_INPUT_INVALID`.
- OAuth clients receive authorization only after an explicit consent step. Signing in, or an existing session cookie, never grants a client by itself. Consent and login forms carry a per-page token bound to an HttpOnly cookie on the authorization path.
- Reusing a rotated MCP refresh token revokes every token issued to that client and user. Dynamic client registration is rate limited per IP.
- Registration, login, guest-session creation, and email/password actions are rate limited. Local development uses the bounded in-memory adapter; production uses the atomic Upstash Redis adapter configured through `AUTH_RATE_LIMIT_STORE=upstash`, `UPSTASH_REDIS_REST_URL`, and `UPSTASH_REDIS_REST_TOKEN`.
- Authentication request bodies are capped by `AUTH_BODY_MAX_BYTES` (16 KiB by default). Production deployments must use HTTPS origins and a real email provider.

- Only env templates are tracked: `.env.example`, `backend/.env.example`, `frontend/.env.example`.
- `pnpm verify:env-templates`: fails if non-template env files are tracked.
- `pnpm secrets:scan`: scans tracked files for high-risk secret patterns.
- CI workflow runs env-template verification, secret scan, then monorepo build.

## Recommended development order

1. Backend note module (`createNote`, `updateNote`, `listNotes`).
2. Frontend editor shell and autosave integration.
3. Embedding generation and semantic search.
4. Realtime (`noteUpdated`) integration.
