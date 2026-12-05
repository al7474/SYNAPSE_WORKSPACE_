import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getNoteTaskProgress,
  parseMarkdownWithChecklists,
} from "./note-progress";

test("counts completed and pending subtasks while ignoring code samples", () => {
  const progress = getNoteTaskProgress(
    [
      "# Launch the feature",
      "- [x] Define the release scope",
      "- [ ] Complete the implementation",
      "```md",
      "- [x] Example checklist syntax",
      "```",
      "- [ ]   ",
    ].join("\n")
  );

  assert.deepEqual(progress, {
    total: 2,
    completed: 1,
    percent: 50,
    isComplete: false,
  });
});

test("marks a goal complete only when it has at least one subtask and all are checked", () => {
  assert.deepEqual(getNoteTaskProgress("- [x] Ship the feature\n* [X] Update the guide"), {
    total: 2,
    completed: 2,
    percent: 100,
    isComplete: true,
  });
  assert.deepEqual(getNoteTaskProgress("A goal without subtasks"), {
    total: 0,
    completed: 0,
    percent: 0,
    isComplete: false,
  });
});

test("preserves empty checklist blocks without counting them as subtasks", async () => {
  const markdown = "* [ ]\n- [x]\n";
  let parseMarkdownCalled = false;
  const blocks = await parseMarkdownWithChecklists(markdown, async () => {
    parseMarkdownCalled = true;
    return [{ type: "paragraph", content: markdown }];
  });

  assert.equal(parseMarkdownCalled, false);
  assert.deepEqual(
    blocks.map((block) => {
      const props = block.props;
      return props && "checked" in props ? props.checked : undefined;
    }),
    [false, true]
  );
  assert.deepEqual(getNoteTaskProgress(markdown), {
    total: 0,
    completed: 0,
    percent: 0,
    isComplete: false,
  });
});

test("pairs H3 subtask titles with their checkboxes when deriving progress", () => {
  const progress = getNoteTaskProgress(
    "### Finalize the rollout\n\n- [x]\n\n### Publish the release notes\n\n* [ ]\n"
  );

  assert.deepEqual(progress, {
    total: 2,
    completed: 1,
    percent: 50,
    isComplete: false,
  });
});

test("preserves rich Markdown blocks around checklists when loading an existing note", async () => {
  const markdown = [
    "# Release goal",
    "",
    "- [ ] Prepare the deployment",
    "",
    "Keep the following example for reference:",
    "",
    "```ts",
    "const ready = true;",
    "```",
    "",
    "- [x] Review the rollout",
  ].join("\n");
  const parsedMarkdown: string[] = [];
  const blocks = await parseMarkdownWithChecklists(markdown, async (source) => {
    parsedMarkdown.push(source);
    return [{ type: "paragraph", content: source }];
  });

  assert.equal(parsedMarkdown.length, 2);
  assert.equal(parsedMarkdown[0], "# Release goal");
  assert.match(parsedMarkdown[1], /```ts\nconst ready = true;\n```/);
  assert.deepEqual(
    blocks
      .filter((block) => block.type === "checkListItem")
      .map((block) => {
        const props = block.props;
        return props && "checked" in props ? props.checked : undefined;
      }),
    [false, true]
  );
});
