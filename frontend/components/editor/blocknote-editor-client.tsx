"use client";

import { Button } from "@/components/ui/button";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Heading3, ListChecks } from "lucide-react";
import { filterSuggestionItems, type PartialBlock } from "@blocknote/core";
import {
  SuggestionMenuController,
  getDefaultReactSlashMenuItems,
  useCreateBlockNote,
  type DefaultReactSuggestionItem,
  type SuggestionMenuProps,
} from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import { parseMarkdownWithChecklists } from "@/lib/note-progress";

type BlockNoteEditorClientProps = {
  noteId: string;
  markdown: string;
  editable: boolean;
  onMarkdownChange: (markdown: string) => void;
};

const commonSlashMenuGroups = [
  { title: "Headings", itemTitles: new Set(["Heading 1", "Heading 2", "Heading 3"]) },
  { title: "Lists", itemTitles: new Set(["Numbered List", "Bullet List", "Check List"]) },
  { title: "Text", itemTitles: new Set(["Paragraph"]) },
];

function CompactSlashMenu({
  items,
  selectedIndex,
  onItemClick,
}: SuggestionMenuProps<DefaultReactSuggestionItem>) {
  return (
    <div
      role="listbox"
      aria-label="Insert a block"
      className="max-h-80 w-64 overflow-y-auto border border-overlay/15 bg-card p-1.5 shadow-2xl"
    >
      {commonSlashMenuGroups.map((group) => {
        const groupItems = items.filter((item) => group.itemTitles.has(item.title));

        if (groupItems.length === 0) {
          return null;
        }

        return (
          <div key={group.title} role="group" aria-label={group.title} className="mb-1 last:mb-0">
            <p className="px-2 py-1.5 text-micro uppercase tracking-label text-muted-foreground">
              {group.title}
            </p>
            {groupItems.map((item) => {
              const index = items.indexOf(item);

              return (
                <Button
                  key={item.title}
                  variant="unstyled"
                  type="button"
                  role="option"
                  aria-selected={selectedIndex === index}
                  tabIndex={-1}
                  className={[
                    "flex h-9 w-full items-center gap-2 px-2 text-left text-xs text-foreground hover:bg-secondary",
                    selectedIndex === index && "bg-secondary",
                  ].filter(Boolean).join(" ")}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onItemClick?.(item)}
                >
                  <span className="grid h-6 w-6 shrink-0 place-items-center border border-overlay/10 text-muted-foreground">
                    {item.icon}
                  </span>
                  <span className="truncate">{item.title}</span>
                </Button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

export function BlockNoteEditorClient({
  noteId,
  markdown,
  editable,
  onMarkdownChange,
}: BlockNoteEditorClientProps) {
  const editor = useCreateBlockNote();
  const slashMenuItems = useMemo(
    () =>
      getDefaultReactSlashMenuItems(editor).filter((item) =>
        commonSlashMenuGroups.some((group) => group.itemTitles.has(item.title))
      ),
    [editor]
  );
  const getSlashMenuItems = useCallback(
    async (query: string) => filterSuggestionItems(slashMenuItems, query),
    [slashMenuItems]
  );
  const applyingExternalContentRef = useRef(false);
  const lastAppliedMarkdownRef = useRef("");
  const addChecklistItemAfter = useCallback(
    (referenceBlockId: string) => {
      const [checklistItem] = editor.insertBlocks(
        [{ type: "checkListItem", content: "" }],
        referenceBlockId,
        "after"
      );
      editor.setTextCursorPosition(checklistItem.id, "start");
    },
    [editor]
  );
  const handleSubtaskEnter = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (
        event.key !== "Enter" ||
        event.shiftKey ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.currentTarget.ownerDocument.querySelector('[role="listbox"]')
      ) {
        return;
      }

      const { block } = editor.getTextCursorPosition();
      if (block.type !== "checkListItem" || block.content.length > 0) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      addChecklistItemAfter(block.id);
    },
    [addChecklistItemAfter, editor]
  );

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const source = markdown?.trim().length ? markdown : " ";

      if (lastAppliedMarkdownRef.current === source) {
        return;
      }

      applyingExternalContentRef.current = true;
      const parsed = await parseMarkdownWithChecklists(
        source,
        (markdownSegment) => editor.tryParseMarkdownToBlocks(markdownSegment)
      );
      const blocks: PartialBlock[] =
        parsed.length > 0 ? parsed : [{ type: "paragraph" as const, content: "" }];

      if (cancelled) {
        return;
      }

      const currentBlockIds = editor.document.map((block) => block.id);

      if (currentBlockIds.length > 0) {
        editor.replaceBlocks(currentBlockIds, blocks);
      }

      lastAppliedMarkdownRef.current = source;
      applyingExternalContentRef.current = false;
    })();

    return () => {
      cancelled = true;
    };
  }, [editor, markdown, noteId]);

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex min-w-0 items-center gap-3 border-b border-border-strong bg-surface-sunken px-3 py-2">
        <span className="min-w-0 truncate text-label uppercase tracking-label-xs text-neutral-soft">
          Subtasks and details
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button
            variant="unstyled"
            type="button"
            aria-label="Add Goal"
            className="inline-flex items-center gap-1.5 border border-border-strong px-2.5 py-1.5 text-xs text-soft transition-colors hover:border-neutral-strong hover:text-bright disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => {
              const lastBlock = editor.document[editor.document.length - 1];

              if (!lastBlock) {
                return;
              }

              const [goalHeading] = editor.insertBlocks(
                [{ type: "heading", props: { level: 3 }, content: "" }],
                lastBlock.id,
                "after"
              );
              editor.setTextCursorPosition(goalHeading.id, "start");
              editor.focus();
            }}
            disabled={!editable}
            title="Add an H3 goal heading"
          >
            <Heading3 size={14} aria-hidden="true" />
            Add Goal
            <span
              aria-hidden="true"
              className="border border-border-strong px-1 py-0.5 text-micro text-muted-foreground"
            >
              H3
            </span>
          </Button>
          <Button
            variant="unstyled"
            type="button"
            aria-label="Add subtask"
            className="inline-flex items-center gap-1.5 border border-border-strong px-2.5 py-1.5 text-xs text-soft transition-colors hover:border-neutral-strong hover:text-bright disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => {
              const lastBlock = editor.document[editor.document.length - 1];

              if (!lastBlock) {
                return;
              }

              addChecklistItemAfter(lastBlock.id);
              editor.focus();
            }}
            disabled={!editable}
            title="Add a checkable subtask"
          >
            <ListChecks size={14} aria-hidden="true" />
            Add subtask
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <BlockNoteView
          editor={editor}
          editable={editable}
          sideMenu={false}
          slashMenu={false}
          onKeyDownCapture={handleSubtaskEnter}
          onChange={() => {
            if (applyingExternalContentRef.current) {
              return;
            }

            void (async () => {
              const emptySubtaskMarkers: string[] = [];
              const blocks = editor.document.map((block, index) => {
                if (block.type !== "checkListItem" || block.content.length > 0) {
                  return block;
                }

                const marker = `SYNAPSE_EMPTY_SUBTASK_${index}_${Math.random().toString(36).slice(2)}`;
                emptySubtaskMarkers.push(marker);
                return { ...block, content: marker };
              });
              let serialized = await editor.blocksToMarkdownLossy(blocks);
              for (const marker of emptySubtaskMarkers) {
                serialized = serialized.replace(marker, "");
              }

              lastAppliedMarkdownRef.current = serialized;
              onMarkdownChange(serialized);
            })();
          }}
        >
          <SuggestionMenuController
            triggerCharacter="/"
            getItems={getSlashMenuItems}
            suggestionMenuComponent={CompactSlashMenu}
          />
        </BlockNoteView>
      </div>
    </div>
  );
}
