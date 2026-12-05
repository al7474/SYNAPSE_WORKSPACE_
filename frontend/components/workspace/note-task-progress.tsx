"use client";

import { Check } from "lucide-react";
import { getNoteTaskProgress } from "@/lib/note-progress";

type NoteTaskProgressProps = {
  markdown: string;
  compact?: boolean;
};

export function NoteTaskProgress({ markdown, compact = false }: NoteTaskProgressProps) {
  const progress = getNoteTaskProgress(markdown);
  const status = progress.isComplete
    ? "Completed"
    : progress.total > 0
      ? "In progress"
      : "Not started";
  const summary =
    progress.total > 0
      ? `${progress.completed} of ${progress.total} subtasks`
      : "No subtasks yet";

  return (
    <section
      aria-label="Goal progress"
      data-testid="note-task-progress"
      className={
        compact
          ? "border-t border-overlay/10 pt-2.5"
          : "border border-border-strong bg-card-translucent/40 p-3"
      }
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          {!compact && (
            <p className="mb-1 text-micro uppercase tracking-label text-muted-foreground">
              Subtask progress
            </p>
          )}
          <p className="truncate text-xs text-foreground">{summary}</p>
        </div>
        <span
          className={[
            "flex shrink-0 items-center gap-1 text-micro uppercase tracking-label",
            progress.isComplete ? "text-success-foreground" : "text-muted-foreground",
          ].join(" ")}
          data-testid="note-completion-status"
        >
          {progress.isComplete && <Check size={13} aria-hidden="true" />}
          {status}
        </span>
      </div>

      {progress.total > 0 ? (
        <div
          role="progressbar"
          aria-label="Subtask completion"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.completed}
          aria-valuetext={`${summary} completed`}
          className="mt-2 h-1.5 overflow-hidden bg-secondary"
        >
          <div
            className={[
              "h-full transition-[width] duration-200 ease-out",
              progress.isComplete ? "bg-success-strong" : "bg-primary",
            ].join(" ")}
            style={{ width: `${progress.percent}%` }}
          />
        </div>
      ) : (
        <p className="mt-1 text-micro text-muted-foreground">
          Add subtasks to track this goal.
        </p>
      )}
    </section>
  );
}
