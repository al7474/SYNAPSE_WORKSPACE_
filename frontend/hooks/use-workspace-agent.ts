"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { askWorkspaceAgent, type AgentMessage, type WorkspaceAgentAnswer } from "@/lib/workspace-agent-api";

export const MIN_AGENT_QUESTION_LENGTH = 2;
const HISTORY_EXCHANGE_LIMIT = 3;

export type AgentTurn = {
  id: number;
  question: string;
  status: "pending" | "answered" | "failed";
  result: WorkspaceAgentAnswer | null;
  error: string | null;
};

type UseWorkspaceAgentOptions = {
  activeShareToken: string | null;
  onStatusChange: (status: string) => void;
};

/** Builds the follow-up context from the most recent answered exchanges. */
function buildHistory(turns: AgentTurn[]): AgentMessage[] {
  return turns
    .filter((turn) => turn.status === "answered")
    .slice(-HISTORY_EXCHANGE_LIMIT)
    .flatMap((turn): AgentMessage[] => {
      const userMessage: AgentMessage = { role: "user", content: turn.question };
      return turn.result?.answer
        ? [userMessage, { role: "assistant", content: turn.result.answer }]
        : [userMessage];
    });
}

export function useWorkspaceAgent({ activeShareToken, onStatusChange }: UseWorkspaceAgentOptions) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<AgentTurn[]>([]);
  const turnsRef = useRef<AgentTurn[]>([]);
  const nextTurnIdRef = useRef(1);
  // Incremented on reset so answers from a discarded conversation are ignored.
  const conversationIdRef = useRef(0);
  const isAsking = turns.some((turn) => turn.status === "pending");

  const updateTurns = useCallback((update: (previous: AgentTurn[]) => AgentTurn[]) => {
    turnsRef.current = update(turnsRef.current);
    setTurns(turnsRef.current);
  }, []);

  const resetConversation = useCallback(() => {
    conversationIdRef.current += 1;
    setQuestion("");
    updateTurns(() => []);
  }, [updateTurns]);

  useEffect(() => {
    resetConversation();
  }, [activeShareToken, resetConversation]);

  const runTurn = useCallback(
    async (turnQuestion: string, previousTurns: AgentTurn[]) => {
      const conversationId = conversationIdRef.current;
      const turn: AgentTurn = {
        id: nextTurnIdRef.current++,
        question: turnQuestion,
        status: "pending",
        result: null,
        error: null,
      };
      updateTurns(() => [...previousTurns, turn]);
      onStatusChange("Workspace assistant is searching your projects");

      try {
        const result = await askWorkspaceAgent({
          question: turnQuestion,
          history: buildHistory(previousTurns),
          shareToken: activeShareToken,
        });

        if (conversationId !== conversationIdRef.current) {
          return;
        }

        updateTurns((current) =>
          current.map((candidate) =>
            candidate.id === turn.id ? { ...candidate, status: "answered", result } : candidate
          )
        );
        onStatusChange("Workspace assistant answered");
      } catch (error) {
        if (conversationId !== conversationIdRef.current) {
          return;
        }

        const message = error instanceof Error ? error.message : "The workspace assistant is unavailable";
        updateTurns((current) =>
          current.map((candidate) =>
            candidate.id === turn.id ? { ...candidate, status: "failed", error: message } : candidate
          )
        );
        onStatusChange(message);
      }
    },
    [activeShareToken, onStatusChange, updateTurns]
  );

  const ask = useCallback(
    async (questionOverride?: string) => {
      const nextQuestion = (questionOverride ?? question).trim();

      if (nextQuestion.length < MIN_AGENT_QUESTION_LENGTH || turnsRef.current.some((turn) => turn.status === "pending")) {
        return;
      }

      setQuestion("");
      await runTurn(nextQuestion, turnsRef.current);
    },
    [question, runTurn]
  );

  const retryTurn = useCallback(
    async (turnId: number) => {
      const failedTurn = turnsRef.current.find((turn) => turn.id === turnId && turn.status === "failed");

      if (!failedTurn || turnsRef.current.some((turn) => turn.status === "pending")) {
        return;
      }

      await runTurn(
        failedTurn.question,
        turnsRef.current.filter((turn) => turn.id !== turnId)
      );
    },
    [runTurn]
  );

  return { question, setQuestion, turns, isAsking, ask, retryTurn, resetConversation };
}
