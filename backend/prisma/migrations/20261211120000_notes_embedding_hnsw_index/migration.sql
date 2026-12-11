-- Approximate nearest-neighbour index for cosine semantic search (pgvector `<=>`).
-- Prisma cannot declare indexes on Unsupported("vector") columns, so the index is managed here.
CREATE INDEX IF NOT EXISTS "idx_notes_embedding_hnsw"
  ON "notes" USING hnsw ("embedding" vector_cosine_ops);
