"use client";

import { FolderKanban } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import type { ProjectSearchResult } from "@/lib/workspace-agent-api";

type ProjectSearchCardProps = {
  project: ProjectSearchResult;
  onSelect: (project: ProjectSearchResult) => void;
};

export function ProjectSearchCard({ project, onSelect }: ProjectSearchCardProps) {
  const { board, goalCount, completedGoalCount, relatedNoteCount, relatedNoteTitles } = project;
  const percent = goalCount > 0 ? Math.round((completedGoalCount / goalCount) * 100) : 0;
  const isComplete = goalCount > 0 && completedGoalCount === goalCount;
  const progressSummary =
    goalCount > 0 ? `${completedGoalCount} of ${goalCount} goals completed` : "No goals yet";

  return (
    <article data-testid="project-search-card" data-board-id={board.id} className="min-w-0">
      <Button
        variant="unstyled"
        type="button"
        className="flex h-full w-full flex-col gap-3 border border-overlay/10 bg-card-translucent/40 p-4.25 text-left transition-[border-color,box-shadow] duration-200 ease-out hover:border-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        onClick={() => onSelect(project)}
        aria-label={`Open project ${board.name}`}
      >
        <div className="flex min-w-0 items-start gap-2">
          <FolderKanban size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
          <Heading level={3} className="min-w-0 flex-1 truncate text-xs uppercase tracking-caps text-foreground">
            {board.name}
          </Heading>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {project.nameMatched && (
            <Badge variant="outline" className="rounded-none text-micro uppercase tracking-label">
              Name match
            </Badge>
          )}
          {relatedNoteCount > 0 && (
            <Badge variant="secondary" className="rounded-none text-micro uppercase tracking-label">
              {relatedNoteCount === 1 ? "1 related note" : `${relatedNoteCount} related notes`}
            </Badge>
          )}
        </div>

        {relatedNoteTitles.length > 0 && (
          <ul className="space-y-1 text-xs text-muted-foreground" aria-label="Related notes">
            {relatedNoteTitles.map((title, index) => (
              <li key={`${title}-${index}`} className="truncate">
                {title}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-auto border-t border-overlay/10 pt-2.5">
          <p className="text-xs text-foreground">{progressSummary}</p>
          {goalCount > 0 && (
            <div
              role="progressbar"
              aria-label="Project goal completion"
              aria-valuemin={0}
              aria-valuemax={goalCount}
              aria-valuenow={completedGoalCount}
              aria-valuetext={progressSummary}
              className="mt-2 h-1.5 overflow-hidden bg-secondary"
            >
              <div
                className={[
                  "h-full transition-[width] duration-200 ease-out",
                  isComplete ? "bg-success-strong" : "bg-primary",
                ].join(" ")}
                style={{ width: `${percent}%` }}
              />
            </div>
          )}
        </div>
      </Button>
    </article>
  );
}
