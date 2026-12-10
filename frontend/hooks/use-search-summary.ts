"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { searchBoardSummary, type SearchSummaryResult } from "@/lib/notes-api";

type UseSearchSummaryOptions = {
  activeBoardId: string;
  activeShareToken: string | null;
  query: string;
};

export type SearchSummaryState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; result: SearchSummaryResult }
  | { status: "error"; message: string };

const SUMMARY_SOURCE_LIMIT = 5;

export function useSearchSummary({ activeBoardId, activeShareToken, query }: UseSearchSummaryOptions) {
  const [state, setState] = useState<SearchSummaryState>({ status: "idle" });
  const requestSeqRef = useRef(0);

  const resetSummary = useCallback(() => {
    requestSeqRef.current += 1;
    setState({ status: "idle" });
  }, []);

  useEffect(() => {
    resetSummary();
  }, [activeBoardId, activeShareToken, query, resetSummary]);

  const requestSummary = useCallback(async () => {
    const requestId = ++requestSeqRef.current;
    setState({ status: "loading" });

    try {
      const result = await searchBoardSummary({
        boardId: activeBoardId,
        shareToken: activeShareToken,
        query: query.trim(),
        limit: SUMMARY_SOURCE_LIMIT,
      });

      if (requestId !== requestSeqRef.current) {
        return;
      }

      setState({ status: "ready", result });
    } catch (error) {
      if (requestId !== requestSeqRef.current) {
        return;
      }

      setState({
        status: "error",
        message: error instanceof Error ? error.message : "Summary is unavailable right now",
      });
    }
  }, [activeBoardId, activeShareToken, query]);

  return { state, requestSummary };
}
