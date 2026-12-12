"use client";

import { useEffect, useRef } from "react";
import { ArrowLeft, ArrowRight, FileText, MessageSquarePlus, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AgentAnswerText } from "@/components/workspace/agent-answer-text";
import { ProjectSearchCard } from "@/components/workspace/project-search-card";
import type { AgentTurn } from "@/hooks/use-workspace-agent";
import type { WorkspaceAgentAnswer } from "@/lib/workspace-agent-api";
import type { Board, Note } from "@/types/workspace";

type WorkspaceAgentPanelProps = {
  turns: AgentTurn[];
  isAsking: boolean;
  boards: Board[];
  onRetry: (turnId: number) => void;
  onResetConversation: () => void;
  onClose: () => void;
  onOpenNote: (note: Note) => void;
  onOpenProject: (board: Board) => void;
};

const MAX_RELATED_PROJECTS = 4;

function citedSources(result: WorkspaceAgentAnswer): Array<{ number: number; note: Note }> {
  const numbers =
    result.citedSourceNumbers.length > 0
      ? result.citedSourceNumbers
      : result.sources.map((_note, index) => index + 1);

  return numbers.flatMap((number) => {
    const note = result.sources[number - 1];
    return note ? [{ number, note }] : [];
  });
}

export function WorkspaceAgentPanel({
  turns,
  isAsking,
  boards,
  onRetry,
  onResetConversation,
  onClose,
  onOpenNote,
  onOpenProject,
}: WorkspaceAgentPanelProps) {
  const latestTurnRef = useRef<HTMLLIElement>(null);
  const boardNames = new Map(boards.map((board) => [board.id, board.name]));

  useEffect(() => {
    latestTurnRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [turns.length]);

  return (
    <div className="mx-auto w-full max-w-3xl min-w-0 workspace-surface-enter" data-testid="workspace-agent-panel">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Button variant="outline" size="sm" type="button" onClick={onClose}>
          <ArrowLeft size={14} aria-hidden="true" />
          Back to board
        </Button>
        <Button variant="outline" size="sm" type="button" onClick={onResetConversation} disabled={isAsking}>
          <MessageSquarePlus size={14} aria-hidden="true" />
          New conversation
        </Button>
      </div>

      <ol className="space-y-4" aria-label="Conversation">
        {turns.map((turn, index) => (
          <li
            key={turn.id}
            ref={index === turns.length - 1 ? latestTurnRef : undefined}
            className="space-y-2"
            data-testid="agent-turn"
          >
            <p className="ml-auto w-fit max-w-xl border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground">
              {turn.question}
            </p>

            <div className="border border-overlay/10 bg-card-translucent/40 p-4.25" aria-live="polite">
              {turn.status === "pending" && (
                <p role="status" className="animate-pulse text-micro uppercase tracking-label text-muted-foreground">
                  Searching your projects...
                </p>
              )}

              {turn.status === "failed" && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p role="alert" className="text-xs text-destructive">
                    {turn.error}
                  </p>
                  <Button variant="outline" size="sm" type="button" onClick={() => onRetry(turn.id)} disabled={isAsking}>
                    <RotateCcw size={14} aria-hidden="true" />
                    Retry
                  </Button>
                </div>
              )}

              {turn.status === "answered" && turn.result && (
                <AgentTurnAnswer
                  result={turn.result}
                  boardNames={boardNames}
                  onOpenNote={onOpenNote}
                  onOpenProject={onOpenProject}
                />
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

type AgentTurnAnswerProps = {
  result: WorkspaceAgentAnswer;
  boardNames: Map<string, string>;
  onOpenNote: (note: Note) => void;
  onOpenProject: (board: Board) => void;
};

function AgentTurnAnswer({ result, boardNames, onOpenNote, onOpenProject }: AgentTurnAnswerProps) {
  const sources = citedSources(result);
  const hasMatches = result.sources.length > 0 || result.projects.length > 0;

  return (
    <div className="space-y-3">
      {!result.semanticSearchAvailable && (
        <p role="status" className="border border-warning-border/30 px-3 py-2 text-xs text-warning-text">
          Semantic search is temporarily unavailable, so only project names were matched.
        </p>
      )}

      {result.answer ? (
        <AgentAnswerText answer={result.answer} sources={result.sources} onOpenSource={onOpenNote} />
      ) : (
        <p className="text-xs text-muted-foreground">
          {hasMatches
            ? "The AI assistant is unavailable right now. These notes and projects look related to your question."
            : "No related notes or projects were found. Try different words or a broader question."}
        </p>
      )}

      {sources.length > 0 && (
        <div className="border-t border-overlay/10 pt-3">
          <p className="mb-2 text-label uppercase tracking-label-lg text-muted-foreground">Sources</p>
          <ul className="space-y-1" aria-label="Sources">
            {sources.map(({ number, note }) => (
              <li key={note.id}>
                <Button
                  variant="unstyled"
                  type="button"
                  className="flex w-full min-w-0 items-center gap-2 px-1 py-1 text-left text-xs text-foreground hover:bg-overlay/5"
                  onClick={() => onOpenNote(note)}
                >
                  <span className="shrink-0 text-micro text-primary">[{number}]</span>
                  <FileText size={12} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{note.title || "Untitled"}</span>
                  <span className="shrink-0 truncate text-micro uppercase tracking-label text-muted-foreground">
                    {boardNames.get(note.boardId) ?? "Shared project"}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {result.projects.length > 0 && (
        <div className="border-t border-overlay/10 pt-3">
          <p className="mb-2 text-label uppercase tracking-label-lg text-muted-foreground">Related projects</p>
          <ul className="grid gap-3 sm:grid-cols-2" aria-label="Related projects">
            {result.projects.slice(0, MAX_RELATED_PROJECTS).map((project) => (
              <li key={project.board.id} className="min-w-0">
                <ProjectSearchCard project={project} onSelect={(selected) => onOpenProject(selected.board)} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {result.searchQueries.length > 0 && (
          <p className="min-w-0 truncate text-micro uppercase tracking-label text-muted-foreground">
            Searched for: {result.searchQueries.join(" · ")}
          </p>
        )}
        {result.recommendedProject && (
          <Button
            variant="default"
            size="sm"
            type="button"
            className="ml-auto"
            onClick={() => result.recommendedProject && onOpenProject(result.recommendedProject)}
          >
            Open {result.recommendedProject.name}
            <ArrowRight size={14} aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  );
}
