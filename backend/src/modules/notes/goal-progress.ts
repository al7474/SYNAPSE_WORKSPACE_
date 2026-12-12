const FENCE_PATTERN = /^\s*(`{3,}|~{3,})/;
const GOAL_HEADING_PATTERN = /^\s*###\s+(.+?)\s*#*\s*$/;
const CHECKLIST_ITEM_PATTERN = /^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/;

/**
 * Mirrors the goal rule in frontend/lib/note-progress.ts: a note is a goal whose subtasks are
 * its non-empty checklist items (an empty item takes the preceding H3 as its title). The goal
 * is complete only when at least one subtask exists and every subtask is checked.
 */
export function isGoalComplete(markdown: string): boolean {
  let fencedCodeMarker: "`" | "~" | null = null;
  let pendingGoalTitle: string | null = null;
  let subtaskCount = 0;

  for (const line of markdown.split(/\r?\n/)) {
    const fence = line.match(FENCE_PATTERN);

    if (fence) {
      const marker = fence[1].startsWith("~") ? "~" : "`";

      if (fencedCodeMarker === null) {
        fencedCodeMarker = marker;
      } else if (fencedCodeMarker === marker) {
        fencedCodeMarker = null;
      }
      continue;
    }

    if (fencedCodeMarker) {
      continue;
    }

    const goalHeading = line.match(GOAL_HEADING_PATTERN);

    if (goalHeading) {
      pendingGoalTitle = goalHeading[1].trim();
      continue;
    }

    const checklistItem = line.match(CHECKLIST_ITEM_PATTERN);

    if (checklistItem) {
      const subtaskText = checklistItem[2].trim() || pendingGoalTitle || "";
      pendingGoalTitle = null;

      if (subtaskText.length === 0) {
        continue;
      }

      if (checklistItem[1].toLowerCase() !== "x") {
        return false;
      }

      subtaskCount += 1;
      continue;
    }

    if (line.trim()) {
      pendingGoalTitle = null;
    }
  }

  return subtaskCount > 0;
}
