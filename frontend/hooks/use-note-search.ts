"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { searchBoardNotes } from "@/lib/notes-api";
import type { Note } from "@/types/workspace";

type UseNoteSearchOptions = {
  activeBoardId: string;
  activeShareToken: string | null;
  onStatusChange: (status: string) => void;
};

export function useNoteSearch({
  activeBoardId,
  activeShareToken,
  onStatusChange,
}: UseNoteSearchOptions) {
  const [searchText, setSearchText] = useState("");
  const [minSimilarity, setMinSimilarity] = useState(0.62);
  const [isManualSearching, setIsManualSearching] = useState(false);
  const [semanticResults, setSemanticResults] = useState<Note[] | null>(null);
  const autoSearchDebounceRef = useRef<number | null>(null);
  const semanticRequestSeqRef = useRef(0);
  const manualRequestIdRef = useRef<number | null>(null);

  const clearSemanticResults = useCallback(() => {
    semanticRequestSeqRef.current += 1;
    manualRequestIdRef.current = null;
    setIsManualSearching(false);
    setSemanticResults(null);
  }, []);

  const removeSemanticResult = useCallback((noteId: string) => {
    setSemanticResults((previousResults) =>
      previousResults ? previousResults.filter((note) => note.id !== noteId) : null
    );
  }, []);

  const runSemanticSearch = useCallback(
    async (rawQuery: string, mode: "auto" | "manual") => {
      if (!activeBoardId) {
        return;
      }

      const requestId = ++semanticRequestSeqRef.current;
      const query = rawQuery.trim();
      const isManual = mode === "manual";

      manualRequestIdRef.current = null;
      setIsManualSearching(false);

      if (!query) {
        setSemanticResults(null);
        onStatusChange("Showing latest notes");
        return;
      }

      if (query.length < 3) {
        setSemanticResults(null);
        if (isManual) {
          onStatusChange("Type at least 3 characters for semantic search");
        }
        return;
      }

      if (isManual) {
        manualRequestIdRef.current = requestId;
        setIsManualSearching(true);
        onStatusChange("Running semantic search...");
      }

      try {
        const results = await searchBoardNotes({
          boardId: activeBoardId,
          shareToken: activeShareToken,
          query,
          limit: 8,
          minSimilarity,
        });

        if (requestId !== semanticRequestSeqRef.current) {
          return;
        }

        setSemanticResults(results);
        onStatusChange(`Semantic search results: ${results.length}`);
      } catch (error) {
        if (requestId !== semanticRequestSeqRef.current) {
          return;
        }

        onStatusChange(error instanceof Error ? error.message : "Semantic search failed");
      } finally {
        if (manualRequestIdRef.current === requestId) {
          manualRequestIdRef.current = null;
          setIsManualSearching(false);
        }
      }
    },
    [activeBoardId, activeShareToken, minSimilarity, onStatusChange]
  );

  useEffect(() => {
    clearSemanticResults();
  }, [activeBoardId, activeShareToken, clearSemanticResults]);

  useEffect(() => {
    if (autoSearchDebounceRef.current !== null) {
      window.clearTimeout(autoSearchDebounceRef.current);
    }

    autoSearchDebounceRef.current = window.setTimeout(() => {
      void runSemanticSearch(searchText, "auto");
    }, 450);

    return () => {
      if (autoSearchDebounceRef.current !== null) {
        window.clearTimeout(autoSearchDebounceRef.current);
      }
    };
  }, [minSimilarity, runSemanticSearch, searchText]);

  return {
    searchText,
    setSearchText,
    minSimilarity,
    setMinSimilarity,
    isManualSearching,
    semanticResults,
    clearSemanticResults,
    removeSemanticResult,
    runSemanticSearch,
  };
}
