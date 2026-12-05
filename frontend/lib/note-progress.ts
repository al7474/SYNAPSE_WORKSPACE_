import type { PartialBlock } from "@blocknote/core";

export type NoteTaskProgress = {
  total: number;
  completed: number;
  percent: number;
  isComplete: boolean;
};

type ChecklistTask = {
  checked: boolean;
  text: string;
};

function extractChecklistTasks(markdown: string): ChecklistTask[] {
  const tasks: ChecklistTask[] = [];
  let fencedCodeMarker: "`" | "~" | null = null;
  let pendingGoalTitle: string | null = null;

  for (const line of markdown.split(/\r?\n/)) {
    const fence = line.match(/^\s*(`{3,}|~{3,})/);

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

    const goalHeading = line.match(/^\s*###\s+(.+?)\s*#*\s*$/);
    if (goalHeading) {
      pendingGoalTitle = goalHeading[1].trim();
      continue;
    }

    const task = line.match(/^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/);

    if (task) {
      const taskText = task[2].trim() || pendingGoalTitle || "";
      tasks.push({
        checked: task[1].toLowerCase() === "x",
        text: taskText,
      });

      pendingGoalTitle = null;
      continue;
    }

    if (line.trim()) {
      pendingGoalTitle = null;
    }
  }

  return tasks;
}

export function getNoteTaskProgress(markdown: string): NoteTaskProgress {
  const tasks = extractChecklistTasks(markdown).filter((task) => task.text.length > 0);
  const completed = tasks.filter((task) => task.checked).length;
  const total = tasks.length;

  return {
    total,
    completed,
    percent: total > 0 ? Math.round((completed / total) * 100) : 0,
    isComplete: total > 0 && completed === total,
  };
}

export async function parseMarkdownWithChecklists(
  markdown: string,
  parseMarkdown: (source: string) => Promise<PartialBlock[]>
): Promise<PartialBlock[]> {
  if (extractChecklistTasks(markdown).length === 0) {
    return parseMarkdown(markdown);
  }

  const blocks: PartialBlock[] = [];
  const markdownBuffer: string[] = [];
  let fencedCodeMarker: "`" | "~" | null = null;

  const flushMarkdownBuffer = async (): Promise<void> => {
    const source = markdownBuffer.join("\n").trim();
    markdownBuffer.length = 0;

    if (source) {
      blocks.push(...(await parseMarkdown(source)));
    }
  };

  for (const line of markdown.split(/\r?\n/)) {
    const fence = line.match(/^\s*(`{3,}|~{3,})/);

    if (fence) {
      const marker = fence[1].startsWith("~") ? "~" : "`";
      if (fencedCodeMarker === null) {
        fencedCodeMarker = marker;
      } else if (fencedCodeMarker === marker) {
        fencedCodeMarker = null;
      }
      markdownBuffer.push(line);
      continue;
    }

    if (fencedCodeMarker) {
      markdownBuffer.push(line);
      continue;
    }

    const task = line.match(/^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/);

    if (!task) {
      markdownBuffer.push(line);
      continue;
    }

    await flushMarkdownBuffer();
    blocks.push({
      type: "checkListItem",
      props: { checked: task[1].toLowerCase() === "x" },
      content: task[2],
    });
  }

  await flushMarkdownBuffer();
  return blocks;
}
