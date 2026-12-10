"use client";

import { Button } from "@/components/ui/button";
import type { SearchSummaryState } from "@/hooks/use-search-summary";

type SearchSummaryPanelProps = {
  state: SearchSummaryState;
  canRequest: boolean;
  onRequest: () => void;
};

export function SearchSummaryPanel({ state, canRequest, onRequest }: SearchSummaryPanelProps) {
  if (state.status === "idle" && !canRequest) {
    return null;
  }

  return (
    <div className="mt-3 border border-overlay/10 bg-card-translucent/40 px-inset-lg py-3 text-xs">
      <div className="flex items-center justify-between gap-3">
        <p className="text-label uppercase tracking-label-lg text-muted-foreground">AI summary</p>
        {state.status !== "loading" && (
          <Button
            variant="outline"
            type="button"
            onClick={onRequest}
            disabled={!canRequest}
          >
            Summarize results
          </Button>
        )}
      </div>

      {state.status === "loading" && (
        <p className="mt-2 text-muted-foreground">Summarizing relevant notes...</p>
      )}

      {state.status === "error" && (
        <p className="mt-2 text-destructive" role="alert">
          {state.message}. The matching notes are still shown below.
        </p>
      )}

      {state.status === "ready" && state.result.summary === null && (
        <p className="mt-2 text-muted-foreground">No related notes found for this query.</p>
      )}

      {state.status === "ready" && state.result.summary !== null && (
        <div className="mt-2 space-y-2">
          <p className="whitespace-pre-line text-foreground">{state.result.summary}</p>
          <p className="text-label uppercase tracking-label-lg text-muted-foreground">
            Based on {state.result.sourceNotes.length} notes
          </p>
        </div>
      )}
    </div>
  );
}
