WITH ranked_notes AS (
  SELECT
    "id",
    (ROW_NUMBER() OVER (
      PARTITION BY "board_id"
      ORDER BY "updated_at" DESC, "id" DESC
    ) - 1)::INTEGER AS "sort_order"
  FROM "notes"
)
UPDATE "notes" AS note
SET "sort_order" = ranked_notes."sort_order"
FROM ranked_notes
WHERE note."id" = ranked_notes."id";
