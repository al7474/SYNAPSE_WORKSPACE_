-- AlterTable
ALTER TABLE "notes" ADD COLUMN     "sort_order" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "idx_notes_board_sort_order" ON "notes"("board_id", "sort_order");
