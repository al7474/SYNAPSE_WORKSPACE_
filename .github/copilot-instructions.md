# Synapse Workspace - Copilot Instructions

You are an expert AI pair programmer. Always generate code following these strict guidelines for "SYNAPSE_WORKSPACE" (Collaborative SaaS Note-taking Platform + IA).

## Tech Stack & Architecture
- **Monorepo:** pnpm workspaces containing `/backend`, `/frontend`, and `/mcp`.
- **Backend:** Node.js, TypeScript, modular feature-based architecture (resolvers separated from services).
- **Frontend:** Next.js (App Router), TypeScript, TailwindCSS, shadcn/ui.
- **Database & ORM:** PostgreSQL with `pgvector` extension (Neon in production, local Docker container for development) fully managed via **Prisma ORM** for schema design, migrations, and database queries.
- **Real-time:** GraphQL (Queries, Mutations, Subscriptions).
- **Text Editor:** BlockNote (block-based rich text editor).

## Database, Prisma & Migrations Rules
- **Prisma Schema:** Always define all database entities, relations, enums, and indexes in `/backend/prisma/schema.prisma`.
- **Database Migrations:** Use Prisma CLI through the root workspace scripts (`pnpm db:migrate:dev --name <migration_name>`) to create and apply development migrations. Use `pnpm db:migrate` to deploy committed migrations. Never write raw, unversioned DDL SQL scripts manually unless configuring raw extensions like `pgvector`.
- **Vector Extension Support:** Handle the `pgvector` column using Prisma's `Unsupported("vector(1024)")` type (or matching dimensions of the chosen model) to ensure seamless compatibility with `pgvector` operators (`<=>`).
- **Type Safety & Queries:** Always query the database using the generated `@prisma/client`. Use `$queryRaw` or `$executeRaw` specifically when executing pgvector similarity search queries that require low-level vector operators.
- **Seeding:** Maintain the seed script at `/backend/prisma/seed.ts`. Its command is configured in `/backend/prisma.config.ts` as `tsx prisma/seed.ts`; invoke it from the repository root with `pnpm db:seed`.

## AI, Embeddings & Resilience Rules
- **Primary Model:** Generate embeddings via **OpenRouter API** using a free model (e.g., `nvidia/llama-nemotron-embed-vl-1b-v2:free` or equivalent, using its respective dimensions like 1024).
- **Vector Storage:** Store embeddings in a `vector(1024)` column in PostgreSQL (matching the exact dimension of the chosen OpenRouter model).
- **Resilience Fallback:** If the OpenRouter API fails (due to rate limits, network errors, or downtime), save the note content successfully via Prisma, but set a flag (`embedding_pending = true`) and handle the failure gracefully without crashing the UI. Inform the user that semantic indexing is queued.
- **Semantic Search:** Query Postgres via Prisma raw queries using pgvector's cosine distance operator (`<=>`).
- **Security:** OpenRouter API keys must be loaded securely via backend environment variables (`OPENROUTER_API_KEY`).

## Code Quality & Production-Ready Standards
- **Strict TypeScript:** Never use `any`. Define strict interfaces/types for all payloads, database models, and GraphQL schemas.
- **Async Handling:** Always use `async/await` with clean `try/catch` blocks.
- **Self-Documenting:** Use clean, intent-revealing variable names. Add JSDoc comments only on complex logic.
- **UX & State Management:** Always handle loading, empty, and error states gracefully. 
- **Free-Tier Host Awareness:** Since the backend is hosted on a free-tier server (e.g., Render) that spins down after inactivity, implement elegant frontend loading states ("Initializing secure workspace environment...") to handle cold-starts gracefully.

## Backend Architecture
- **Composition root:** Keep `backend/src/index.ts` focused on process startup, dependency wiring, server lifecycle, and shutdown. Keep HTTP dispatch in `backend/src/http/`; put scheduled maintenance in explicit worker modules with start/stop lifecycles.
- **Transport boundaries:** Keep HTTP parsing, status codes, cookies, and protocol responses in HTTP handlers; keep GraphQL resolvers thin by translating validated arguments, calling services, and publishing events.
- **Domain services:** Put authorization and business rules in feature services, not in transport handlers. Reuse the same service rules across GraphQL and MCP instead of duplicating them.
- **Database access:** Use generated Prisma Client directly in feature services. Use parameterized raw Prisma queries only for operations Prisma cannot express, such as pgvector operators.
- **Module cohesion:** Keep code in the existing feature modules (`auth`, `notes`, `embeddings`, `subscriptions`, and `mcp`). Split a module when it has independent responsibilities or lifecycle, not only to reduce line count; avoid generic repository or service layers without a concrete reuse need.
- **Boundary validation:** Validate and normalize untrusted HTTP, GraphQL, and MCP input at the transport boundary; pass typed values into services and preserve explicit errors.

## Frontend Architecture
- **Route composition:** Keep `frontend/app/page.tsx` as the composition root. Route files should select and wire feature components, not contain feature business logic.
- **Feature API modules:** Keep typed GraphQL operations and request/response mapping in domain API modules such as `frontend/lib/notes-api.ts` and `frontend/lib/boards-api.ts`. Keep `graphql-client.ts` focused on transport, CSRF, and shared GraphQL errors.
- **Focused hooks:** Hooks should coordinate one domain workflow. Extract independent lifecycle concerns such as autosave, semantic search, realtime subscriptions, and drag interactions into focused hooks rather than growing a single feature hook.
- **Presentational components:** Keep components focused on rendering and typed callbacks. Extract reusable or complex UI elements, such as individual note cards, instead of mixing them with grid-level interaction logic.
- **Domain types:** Keep cross-feature contracts in `frontend/types/workspace.ts`; keep types used by only one feature next to that feature.
- **Goal progress:** Treat BlockNote Markdown as the source of truth. H3 headings organize goal sections; checklist items are subtasks. Count non-empty checklist items and use a preceding H3 as the title for an otherwise empty item. Derive completion only when at least one subtask exists and all are checked; preserve other Markdown content when parsing.
- **State management:** Prefer local React state and the existing API/hooks. Add a global state or caching dependency only when a clear requirement cannot be met with current patterns.

## Testing & Validation
- **During implementation:** Run the smallest test or check that directly verifies the changed behavior. Do not run broad or core regression suites for unrelated changes or after every edit.
- **Avoid redundant runs:** Run each relevant check once after a coherent change. Repeat it only if the relevant code, test, or configuration changed afterward, or if the result failed or was ambiguous.
- **When focused coverage is missing:** Use a small, relevant smoke check when practical; otherwise state what could not be verified. Do not substitute unrelated broad suites.
- **Before uploading code:** Run the core regression suites once, or rely on repository CI when it will run for the push or pull request. Do not run the same broad suites locally and again through CI without a specific reason. The configured suites are `pnpm test`, `pnpm test:integration`, and `pnpm e2e`.

## UI, UX & Design Consistency
- **Design System:** Always use `shadcn/ui` components located in `@/components/ui/` instead of writing raw HTML elements.
- **Styling:** Rely strictly on Tailwind CSS utility classes and semantic variables (e.g., `bg-background`, `text-foreground`, `bg-primary`, `rounded-md`). Do NOT hardcode hex colors or custom pixel values.
- **Layouts:** Use Next.js layout files for route-level shells (for example `app/layout.tsx`). The workspace is a single route, so `app/page.tsx` stays the composition root that wires hooks to the sidebar, header, and content components, as defined in `docs/ARCHITECTURE.md`.

## Language & Communication
- **Chat Interaction:** The user may prompt you and chat with you in Spanish. You should reply in Spanish during the chat conversation to keep communication comfortable.
- **Project Language:** All source-controlled project content that you create or modify MUST be in English. This includes code, identifiers, comments, database schemas, API types, configuration, tests, documentation, architecture descriptions and diagrams, and file and folder names. Do not add Spanish text to project files.
- **Chat Language:** Regardless of the language used in project files, reply to the user in Spanish when they write in Spanish.