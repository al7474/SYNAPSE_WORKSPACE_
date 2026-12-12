import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";

function noteDescription(page: Page): Locator {
  return page.getByLabel("Note description").locator('[contenteditable="true"]');
}

async function enterDemo(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByTestId("enter-demo")).toBeVisible();
  await page.getByTestId("enter-demo").click();
  await expect(page.getByTestId("logout")).toBeVisible();
  await expect(page.getByTestId("create-note")).toBeVisible();
}

async function deleteDemoWorkspace(page: Page): Promise<void> {
  const deleteButton = page.getByRole("button", { name: "Delete demo workspace" });

  if (await deleteButton.count() === 0) {
    return;
  }

  await deleteButton.click();
  const dialog = page.getByRole("dialog", { name: "Delete this demo workspace?" });
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByTestId("enter-demo")).toBeVisible();
}

async function createSavedNote(page: Page, title: string, content: string): Promise<void> {
  await page.getByTestId("create-note").click();
  await expect(page.getByLabel("Note title")).toHaveValue("Untitled Note");
  await page.getByLabel("Note title").fill(title);
  await noteDescription(page).fill(content);
  await expect(page.getByTestId("autosave-status")).toHaveText(/Saved at \d/, {
    timeout: 10_000,
  });
}

async function createBoardForTest(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "New Board" }).click();
  await page.locator("#board-action-name").fill(name);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
}

async function selectBoardForTest(page: Page, name: string): Promise<void> {
  const boardHeader = page.getByText(new RegExp(`^${name} / \\d+ notes?$`));

  if (await boardHeader.count() > 0) {
    return;
  }

  const subscription = page.waitForResponse(
    (response) => response.url().includes("noteUpdated") && response.status() === 200,
    { timeout: 10_000 }
  );
  await page.getByRole("button", { name, exact: true }).click();
  await expect(boardHeader).toBeVisible();
  await subscription;
}

async function openSecondClient(page: Page): Promise<{ context: BrowserContext; page: Page }> {
  const browser = page.context().browser();

  if (!browser) {
    throw new Error("The E2E test requires a browser context");
  }

  const context = await browser.newContext({
    storageState: {
      cookies: await page.context().cookies(),
      origins: [],
    },
  });
  const secondPage = await context.newPage();
  const noteUpdatedSubscription = secondPage.waitForResponse(
    (response) => response.url().includes("noteUpdated") && response.status() === 200,
    { timeout: 10_000 }
  );

  await secondPage.goto("/");
  await expect(secondPage.getByTestId("logout")).toBeVisible();
  await expect(secondPage.getByTestId("create-note")).toBeVisible();
  await noteUpdatedSubscription;

  return { context, page: secondPage };
}

test("enters Demo Mode and exposes a ready workspace", async ({ page }) => {
  await enterDemo(page);

  await expect(page.getByText("Temporary workspace")).toBeVisible();
  await expect(page.getByTestId("create-note")).toBeEnabled();
});

test("waits for a waking backend and then loads authentication automatically", async ({ page }) => {
  await page.route("**/readyz", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    await route.continue();
  });

  await page.goto("/");
  await expect(
    page.getByText("The demo server is waking up. This usually takes up to 30 seconds on the free hosting tier.")
  ).toBeVisible();
  await expect(page.getByTestId("enter-demo")).toBeVisible({ timeout: 10_000 });
});

test("creates a note and autosaves title and content", async ({ page }) => {
  await enterDemo(page);
  await createSavedNote(page, "Launch roadmap", "launch roadmap");

  await expect(page.getByLabel("Note title")).toHaveValue("Launch roadmap");
  await expect(noteDescription(page)).toContainText("launch roadmap");
});

test("opens the newly created note when the board already has notes", async ({ page }) => {
  await enterDemo(page);
  await createSavedNote(page, "Existing note", "Existing content");
  await page.getByRole("button", { name: "Close note and return to board" }).click();

  await expect(page.getByTestId("create-note")).toBeVisible();
  await page.getByTestId("create-note").click();

  await expect(page.getByLabel("Note title")).toHaveValue("Untitled Note");
  await expect(noteDescription(page)).not.toContainText("Existing content");
});

test("tracks goal completion from checked BlockNote subtasks", async ({ page }) => {
  await enterDemo(page);

  try {
    await createSavedNote(
      page,
      "Launch the first release",
      "Coordinate the release with the team."
    );
    const savedStatus = await page.getByTestId("autosave-status").innerText();
    await page.getByRole("button", { name: "Close note and return to board" }).click();

    const goalCard = page.getByTestId("note-card").filter({
      has: page.getByRole("heading", { name: "Launch the first release" }),
    });
    await expect(goalCard.getByTestId("note-task-progress")).toContainText("No subtasks yet");
    await expect(goalCard.getByTestId("note-completion-status")).toHaveText("Not started");
    await goalCard.locator("button").first().click();

    const description = noteDescription(page);
    await expect(description.locator('[data-test="dragHandleAdd"]')).toHaveCount(0);
    await expect(description.locator('[data-test="dragHandle"]')).toHaveCount(0);
    const taskSaveRequest = page.waitForRequest(
      (request) =>
        request.url().includes("/graphql") &&
        request.postData()?.includes("UpdateNote") === true
    );
    await description.getByText("Coordinate the release with the team.").click();
    await page.keyboard.press("End");
    await page.keyboard.press("/");
    const blockMenu = page.getByRole("listbox", { name: "Insert a block" });
    await expect(blockMenu.getByRole("option")).toHaveCount(7);
    await expect(description.getByText("Quote or excerpt")).toHaveCount(0);
    await expect(blockMenu.getByRole("group", { name: "Headings" })).toBeVisible();
    await expect(blockMenu.getByRole("group", { name: "Lists" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Backspace");

    const addGoalButton = page.getByRole("button", { name: "Add Goal" });
    await expect(addGoalButton).toContainText("H3");
    await addGoalButton.click();
    await page.keyboard.type("Release milestone");

    const addSubtaskButton = page.getByRole("button", { name: "Add subtask" });
    await expect(addSubtaskButton).not.toContainText("H3");
    await addSubtaskButton.click();
    await page.keyboard.type("Finalize the release checklist");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Publish the release notes");
    await expect(description.locator("h3")).toHaveCount(1);
    const saveRequest = await taskSaveRequest;
    const savedVariables = JSON.parse(saveRequest.postData() || "{}") as {
      variables?: { content?: string };
    };
    expect(savedVariables.variables?.content).toMatch(/^### Release milestone$/m);
    expect(savedVariables.variables?.content).toMatch(
      /^\s*[*-]\s+\[ \]\s+Finalize the release checklist$/m
    );
    expect(savedVariables.variables?.content).toMatch(
      /^\s*[*-]\s+\[ \]\s+Publish the release notes$/m
    );

    const progress = page.getByTestId("note-task-progress");
    await expect(progress).toContainText("0 of 2 subtasks");
    const checkboxes = description.locator(
      '[data-content-type="checkListItem"] input[type="checkbox"]'
    );
    await expect(checkboxes).toHaveCount(2);
    await checkboxes.nth(0).check();
    await expect(progress).toContainText("1 of 2 subtasks");
    await expect(page.getByTestId("note-completion-status")).toHaveText("In progress");

    await checkboxes.nth(1).check();
    await expect(progress).toContainText("2 of 2 subtasks");
    await expect(page.getByTestId("note-completion-status")).toHaveText("Completed");
    await expect(page.getByTestId("note-completion-status")).toHaveCSS(
      "color",
      "rgb(126, 226, 168)"
    );
    await expect(page.getByTestId("autosave-status")).not.toHaveText(savedStatus, {
      timeout: 10_000,
    });

    await page.getByRole("button", { name: "Close note and return to board" }).click();
    const boardCompletionStatus = goalCard.getByTestId("note-completion-status");
    await expect(boardCompletionStatus).toHaveText("Completed");
    await expect(boardCompletionStatus).toHaveCSS("color", "rgb(126, 226, 168)");
    await expect(goalCard.getByTestId("goal-status-indicator")).toHaveCSS(
      "background-color",
      "rgb(67, 194, 81)"
    );
    await expect(goalCard.getByRole("progressbar").locator("div")).toHaveCSS(
      "background-color",
      "rgb(67, 194, 81)"
    );
    await goalCard.locator("button").first().click();
    const reloadedDescription = noteDescription(page);
    const reloadedCheckboxes = reloadedDescription.locator(
      '[data-content-type="checkListItem"] input[type="checkbox"]'
    );
    await expect(reloadedCheckboxes).toHaveCount(2);
    await expect(reloadedCheckboxes.nth(0)).toBeChecked();
    await expect(reloadedCheckboxes.nth(1)).toBeChecked();

    await page.getByRole("button", { name: "Add subtask" }).click();
    await page.keyboard.press("Enter");
    await expect(reloadedCheckboxes).toHaveCount(4);
  } finally {
    await deleteDemoWorkspace(page);
  }
});

test("reorders a note from its labeled handle and persists the drop position", async ({ page }) => {
  await enterDemo(page);

  try {
    await createSavedNote(page, "First ordered note", "First note content");
    await page.getByRole("button", { name: "Close note and return to board" }).click();
    await createSavedNote(page, "Second ordered note", "Second note content");
    await page.getByRole("button", { name: "Close note and return to board" }).click();

    const firstClientTitles = page.getByTestId("note-card").locator("h3");
    await expect(firstClientTitles).toHaveText(["Second ordered note", "First ordered note"]);

    const sourceCard = page.getByTestId("note-card").filter({
      has: page.getByRole("heading", { name: "Second ordered note" }),
    });
    const targetCard = page.getByTestId("note-card").filter({
      has: page.getByRole("heading", { name: "First ordered note" }),
    });
    const dragHandle = sourceCard.getByRole("button", {
      name: "Drag Second ordered note to reorder",
    });
    const handleBounds = await dragHandle.boundingBox();
    const targetBounds = await targetCard.boundingBox();

    if (!handleBounds || !targetBounds) {
      throw new Error("The note drag handle or drop target is not visible");
    }

    await page.mouse.move(
      handleBounds.x + handleBounds.width / 2,
      handleBounds.y + handleBounds.height / 2
    );
    await page.mouse.down();
    await page.mouse.move(
      targetBounds.x + targetBounds.width * 0.9,
      targetBounds.y + targetBounds.height / 2,
      { steps: 10 }
    );

    await expect(page.getByTestId("note-drag-status")).toContainText(
      /DROP AT POSITION 2 OF 2/i
    );
    await expect(page.getByTestId("note-drag-overlay")).toBeVisible();
    await expect(targetCard.getByText("Drop after", { exact: true })).toBeVisible();
    const reorderResponse = page.waitForResponse((response) =>
      response.request().postData()?.includes("reorderNotes") === true &&
      response.status() === 200
    );
    await page.mouse.up();
    const reorderPayload: {
      data?: { reorderNotes?: Array<{ id: string; title: string }> };
    } = await (await reorderResponse).json();
    expect(reorderPayload.data?.reorderNotes?.map((note) => note.title)).toEqual([
      "First ordered note",
      "Second ordered note",
    ]);

    await expect(firstClientTitles).toHaveText(["First ordered note", "Second ordered note"]);
    const keyboardHandle = page.getByRole("button", {
      name: "Drag First ordered note to reorder",
    });
    const keyboardReorderResponse = page.waitForResponse((response) =>
      response.request().postData()?.includes("reorderNotes") === true &&
      response.status() === 200
    );
    await keyboardHandle.press("ArrowDown");
    await keyboardReorderResponse;
    await expect(firstClientTitles).toHaveText(["Second ordered note", "First ordered note"]);
    const restoreOrderResponse = page.waitForResponse((response) =>
      response.request().postData()?.includes("reorderNotes") === true &&
      response.status() === 200
    );
    await keyboardHandle.press("ArrowUp");
    await restoreOrderResponse;
    await expect(firstClientTitles).toHaveText(["First ordered note", "Second ordered note"]);
  } finally {
    await deleteDemoWorkspace(page);
  }
});

test("answers a workspace assistant question with a citation that opens the note", async ({ page }) => {
  await enterDemo(page);
  try {
    await createSavedNote(page, "Semantic roadmap", "launch roadmap");
    await page.getByRole("button", { name: "Close note and return to board" }).click();
    await createBoardForTest(page, "Unrelated board");
    await selectBoardForTest(page, "Unrelated board");

    const questionInput = page.getByRole("textbox", { name: "Ask the workspace assistant" });
    await questionInput.fill("launch roadmap");
    await questionInput.press("Enter");

    const panel = page.getByTestId("workspace-agent-panel");
    const turn = panel.getByTestId("agent-turn").first();
    await expect(turn).toContainText("Mock assistant answer: the most related note is Semantic roadmap", {
      timeout: 15_000,
    });
    await expect(turn).toContainText("Searched for: launch roadmap");
    await expect(turn.getByTestId("project-search-card").first()).toContainText("1 related note");

    await turn.getByRole("button", { name: "Open source 1: Semantic roadmap" }).click();
    await expect(page.getByLabel("Note title")).toHaveValue("Semantic roadmap");

    await page.getByRole("button", { name: "Close note and return to board" }).click();
    await expect(panel.getByTestId("agent-turn")).toHaveCount(1);

    await panel.getByRole("button", { name: "Back to board" }).click();
    await expect(panel).toHaveCount(0);
  } finally {
    await deleteDemoWorkspace(page);
  }
});

test("logs out and returns to the authentication screen", async ({ page }) => {
  await enterDemo(page);
  await page.getByTestId("logout").click();

  await expect(page.getByTestId("enter-demo")).toBeVisible();
  await expect(page.getByTestId("logout")).toHaveCount(0);
});

test("cancels demo workspace deletion without changing its session or notes", async ({ page }) => {
  await enterDemo(page);
  await createSavedNote(page, "Keep this demo note", "The workspace should remain intact.");

  let deletionRequestCount = 0;
  await page.route("**/auth/guest-session", async (route) => {
    if (route.request().method() === "DELETE") {
      deletionRequestCount += 1;
    }

    await route.continue();
  });

  await page.getByRole("button", { name: "Delete demo workspace" }).click();

  const dialog = page.getByRole("dialog", { name: "Delete this demo workspace?" });
  const cancelButton = dialog.getByRole("button", { name: "Cancel" });
  const deleteButton = dialog.getByRole("button", { name: "Delete", exact: true });

  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(
    "permanently removes all of its boards and notes"
  );
  await expect(cancelButton).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(deleteButton).toBeFocused();
  await cancelButton.click();

  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("logout")).toBeVisible();
  await expect(page.getByLabel("Note title")).toHaveValue("Keep this demo note");
  await expect(noteDescription(page)).toContainText("The workspace should remain intact.");
  expect(deletionRequestCount).toBe(0);
});

test("confirms demo workspace deletion and returns to authentication", async ({ page }) => {
  await enterDemo(page);
  await createSavedNote(page, "Delete with demo workspace", "This note should be removed.");

  await page.getByRole("button", { name: "Delete demo workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this demo workspace?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();

  await expect(page.getByTestId("enter-demo")).toBeVisible();
  await expect(page.getByTestId("logout")).toHaveCount(0);
});

test("keeps demo deletion retryable after a server error", async ({ page }) => {
  await enterDemo(page);
  await page.route("**/auth/guest-session", async (route) => {
    if (route.request().method() === "DELETE") {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Unable to delete demo workspace" }),
      });
      return;
    }

    await route.continue();
  });

  await page.getByRole("button", { name: "Delete demo workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this demo workspace?" });
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();

  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveText("Unable to delete demo workspace");
  await expect(page.getByTestId("logout")).toBeVisible();

  await page.unroute("**/auth/guest-session");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();

  await expect(page.getByTestId("enter-demo")).toBeVisible();
  await expect(page.getByTestId("logout")).toHaveCount(0);
});

test("returns to authentication when the session cookie is gone", async ({ page }) => {
  await enterDemo(page);
  await page.context().clearCookies();
  await page.reload();

  await expect(page.getByTestId("enter-demo")).toBeVisible();
  await expect(page.getByTestId("logout")).toHaveCount(0);
});

test("delivers note updates to a second connected client", async ({ page }) => {
  await enterDemo(page);
  const boardName = "Realtime updates test board";
  let secondClientContext: BrowserContext | null = null;

  try {
    await createBoardForTest(page, boardName);
    const secondClient = await openSecondClient(page);
    secondClientContext = secondClient.context;
    await selectBoardForTest(secondClient.page, boardName);
    await page.getByTestId("create-note").click();
    await expect(page.getByLabel("Note title")).toHaveValue("Untitled Note");
    await page.getByLabel("Note title").fill("Realtime update");
    await noteDescription(page).fill("Shared content");

    const updatedCard = secondClient.page
      .getByTestId("note-card")
      .filter({ hasText: "Realtime update" });
    await expect(updatedCard).toBeVisible({ timeout: 10_000 });
  } finally {
    await secondClientContext?.close();
    await deleteDemoWorkspace(page);
  }
});

test("delivers note deletion to a second connected client", async ({ page }) => {
  await enterDemo(page);
  const boardName = "Realtime deletion test board";
  let secondClientContext: BrowserContext | null = null;

  try {
    await createBoardForTest(page, boardName);
    const secondClient = await openSecondClient(page);
    secondClientContext = secondClient.context;
    await selectBoardForTest(secondClient.page, boardName);
    await createSavedNote(page, "Delete across clients", "Shared content");
    const existingCard = secondClient.page
      .getByTestId("note-card")
      .filter({ hasText: "Delete across clients" });
    await expect(existingCard).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("button", { name: "Confirm delete" }).click();

    const deletedCard = secondClient.page
      .getByTestId("note-card")
      .filter({ hasText: "Delete across clients" });
    await expect(deletedCard).toHaveCount(0, { timeout: 10_000 });
  } finally {
    await secondClientContext?.close();
    await deleteDemoWorkspace(page);
  }
});