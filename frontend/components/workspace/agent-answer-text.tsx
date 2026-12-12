"use client";

import { Fragment, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { Note } from "@/types/workspace";

type AgentAnswerTextProps = {
  answer: string;
  sources: Note[];
  onOpenSource: (note: Note) => void;
};

type AnswerBlock = { kind: "paragraph"; text: string } | { kind: "list"; items: string[] };

const LIST_ITEM_PATTERN = /^\s*[-*•]\s+/;
const INLINE_TOKEN_PATTERN = /(\[\d+\]|\*\*[^*]+\*\*)/g;

/** Groups answer lines into paragraphs and bullet lists so the plain-text answer reads naturally. */
function parseAnswerBlocks(answer: string): AnswerBlock[] {
  const blocks: AnswerBlock[] = [];

  for (const rawLine of answer.split("\n")) {
    const line = rawLine.trim();

    if (!line) {
      continue;
    }

    if (LIST_ITEM_PATTERN.test(line)) {
      const item = line.replace(LIST_ITEM_PATTERN, "");
      const previousBlock = blocks.at(-1);

      if (previousBlock?.kind === "list") {
        previousBlock.items.push(item);
      } else {
        blocks.push({ kind: "list", items: [item] });
      }
    } else {
      blocks.push({ kind: "paragraph", text: line });
    }
  }

  return blocks;
}

export function AgentAnswerText({ answer, sources, onOpenSource }: AgentAnswerTextProps) {
  const renderInline = (text: string): ReactNode =>
    text.split(INLINE_TOKEN_PATTERN).map((token, index) => {
      const citation = /^\[(\d+)\]$/.exec(token);

      if (citation) {
        const source = sources[Number(citation[1]) - 1];

        return source ? (
          <Button
            key={index}
            variant="unstyled"
            type="button"
            className="mx-0.5 inline-flex h-4 min-w-4 items-center justify-center border border-primary/40 px-1 align-text-top text-micro text-primary hover:bg-primary/10"
            onClick={() => onOpenSource(source)}
            title={`Open ${source.title || "Untitled"}`}
            aria-label={`Open source ${citation[1]}: ${source.title || "Untitled"}`}
          >
            {citation[1]}
          </Button>
        ) : null;
      }

      if (token.startsWith("**") && token.endsWith("**")) {
        return (
          <strong key={index} className="font-semibold text-foreground">
            {token.slice(2, -2)}
          </strong>
        );
      }

      return <Fragment key={index}>{token}</Fragment>;
    });

  return (
    <div className="space-y-2 text-xs leading-relaxed text-foreground">
      {parseAnswerBlocks(answer).map((block, index) =>
        block.kind === "list" ? (
          <ul key={index} className="list-disc space-y-1 pl-5">
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInline(item)}</li>
            ))}
          </ul>
        ) : (
          <p key={index}>{renderInline(block.text)}</p>
        )
      )}
    </div>
  );
}
