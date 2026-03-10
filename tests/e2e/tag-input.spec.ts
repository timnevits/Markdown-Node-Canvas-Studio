import { expect, test } from "@playwright/test";

async function openBodyPopover(page: import("@playwright/test").Page, nodeId = "n0001"): Promise<void> {
  await page.getByTestId(`node-${nodeId}`).dblclick();
  await expect(page.getByTestId(`node-body-popover-${nodeId}`)).toBeVisible();
}

test("typing #default in inline title removes it from title without adding a node tag", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.removeItem("mnc:lastSaved");
  });
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 320, y: 280 }, clickCount: 2 });

  const nodeId = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null);
  expect(nodeId).not.toBeNull();
  if (!nodeId) return;

  const editor = page.getByTestId(`node-title-editor-${nodeId}`);
  await editor.type("Task #default ");
  await canvas.click({ position: { x: 20, y: 20 } });

  const state = await page.evaluate((id) => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === id);
    return node ? { title: node.title, tags: node.tags ?? [] } : null;
  }, nodeId);

  expect(state).not.toBeNull();
  if (!state) return;
  expect(state.title).toBe("Task");
  expect(state.tags).not.toContain("#default");
  await expect(page.getByTestId(`node-tags-${nodeId}`)).not.toContainText("#default");
});

test("inline title Enter creates exact typed tag before prefix matches", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const existing = new Set((store.doc.styles ?? []).map((style) => style.name));
    const extras = ["#fish", "#fix"]
      .filter((tag) => !existing.has(tag))
      .map((tag) => ({ name: tag, props: {} as Record<string, string> }));
    window.__MNC_STORE__?.setState({ doc: { ...store.doc, styles: [...(store.doc.styles ?? []), ...extras] } });
  });

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 360, y: 300 }, clickCount: 2 });
  const nodeId = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null);
  expect(nodeId).not.toBeNull();
  if (!nodeId) return;

  const editor = page.getByTestId(`node-title-editor-${nodeId}`);
  await expect(editor).toBeVisible();
  await editor.fill("Task #fi");
  await page.keyboard.press("Enter");
  await canvas.click({ position: { x: 24, y: 24 } });

  const state = await page.evaluate((id) => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === id);
    return node ? { title: node.title, tags: node.tags ?? [] } : null;
  }, nodeId);

  expect(state).not.toBeNull();
  if (!state) return;
  expect(state.title).toBe("Task");
  expect(state.tags).toContain("#fi");
  expect(state.tags).not.toContain("#fish");
});

test("anchored body editor keeps heading markers and commits inline tags on Enter", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              body: "",
              tags: []
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"] });
  });

  await openBodyPopover(page, "n0001");
  const editor = page.getByTestId("node-body-editor-n0001");
  await editor.click();
  await editor.type("# Heading");
  await editor.press("Enter");
  await editor.type("line #alpha");
  await editor.press("Enter");

  const state = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node ? { body: node.body, tags: node.tags ?? [] } : null;
  });

  expect(state).not.toBeNull();
  if (!state) return;
  expect(state.tags).toContain("#alpha");
  expect(state.tags).not.toContain("#heading");
});

test("anchored body inline tag query commits on Enter", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const existing = new Set((store.doc.styles ?? []).map((style) => style.name));
    const extras = ["#canary", "#cat"]
      .filter((tag) => !existing.has(tag))
      .map((tag) => ({ name: tag, props: {} as Record<string, string> }));
    const nextDoc = {
      ...store.doc,
      styles: [...(store.doc.styles ?? []), ...extras],
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              body: "",
              tags: []
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"] });
  });

  await openBodyPopover(page, "n0001");
  const editor = page.getByTestId("node-body-editor-n0001");
  await editor.click();
  await editor.type("Body #ca");

  await page.keyboard.press("Enter");

  const state = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node ? { body: node.body, tags: node.tags ?? [] } : null;
  });

  expect(state).not.toBeNull();
  if (!state) return;
  expect(state.tags).toContain("#ca");
  expect(state.body.trim()).toBe("Body");
});

test("popover tag picker Enter creates exact typed tag before prefix matches", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const existing = new Set((store.doc.styles ?? []).map((style) => style.name));
    const extras = ["#fish", "#fix"]
      .filter((tag) => !existing.has(tag))
      .map((tag) => ({ name: tag, props: {} as Record<string, string> }));
    const nextDoc = {
      ...store.doc,
      styles: [...(store.doc.styles ?? []), ...extras],
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              tags: []
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"] });
  });

  await openBodyPopover(page, "n0001");
  const input = page.getByTestId("node-tag-popover-input-n0001");
  await expect(input).toBeVisible();
  await input.fill("fi");
  await input.press("Enter");

  const tags = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node?.tags ?? [];
  });
  expect(tags).toContain("#fi");
  expect(tags).not.toContain("#fish");
});

test("popover tag picker Enter commits the hovered highlighted option", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const existing = new Set((store.doc.styles ?? []).map((style) => style.name));
    const extras = ["#fish", "#fix"]
      .filter((tag) => !existing.has(tag))
      .map((tag) => ({ name: tag, props: {} as Record<string, string> }));
    const nextDoc = {
      ...store.doc,
      styles: [...(store.doc.styles ?? []), ...extras],
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              tags: []
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"] });
  });

  await openBodyPopover(page, "n0001");
  const input = page.getByTestId("node-tag-popover-input-n0001");
  await expect(input).toBeVisible();
  await input.fill("fi");
  await page.getByTestId("node-tag-popover-options-n0001").getByRole("button", { name: "#fish" }).hover();
  await input.press("Enter");

  const tags = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node?.tags ?? [];
  });
  expect(tags).toContain("#fish");
  expect(tags).not.toContain("#fi");
});

test("tag picker input uses document undo for tag additions", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              tags: []
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"] });
  });

  await openBodyPopover(page, "n0001");
  const input = page.getByTestId("node-tag-popover-input-n0001");
  await expect(input).toBeVisible();
  await input.fill("undo-tag");
  await input.press("Enter");
  await expect(input).toBeFocused();

  let tags = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node?.tags ?? [];
  });
  expect(tags).toContain("#undo-tag");

  await page.keyboard.press(process.platform === "darwin" ? "Meta+KeyZ" : "Control+KeyZ");

  tags = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node?.tags ?? [];
  });
  expect(tags).not.toContain("#undo-tag");
});

test("clicking x on body popover tag chip always removes tag", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              tags: ["#alpha", "#beta", "#gamma"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"] });
  });

  await openBodyPopover(page, "n0001");
  const assigned = page.getByTestId("node-tag-popover-assigned-n0001");
  await expect(assigned).toBeVisible();

  await assigned.locator(".node-tag-popover-chip-remove").first().click();
  await assigned.locator(".node-tag-popover-chip-remove").first().click();
  await assigned.locator(".node-tag-popover-chip-remove").first().click();

  const tags = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node?.tags ?? [];
  });
  expect(tags).toEqual([]);
});

test("torn-off body editor keeps heading markers, commits tags on enter, and honors textFont", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextStyles = [...(store.doc.styles ?? [])];
    const defaultIndex = nextStyles.findIndex((style) => style.name === "#default");
    if (defaultIndex >= 0) {
      nextStyles[defaultIndex] = {
        ...nextStyles[defaultIndex],
        props: { ...nextStyles[defaultIndex].props, textFont: "Georgia" }
      };
    }
    nextStyles.push({ name: "#berry", props: { titleFont: "Monaco", sticker: "🍓" } });
    const nextDoc = {
      ...store.doc,
      documentState: {
        ...(store.doc.documentState ?? {}),
        styleTagPreviews: true
      },
      styles: nextStyles,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              body: "",
              tags: ["#default"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"] });
  });

  await openBodyPopover(page, "n0001");
  await page.getByTestId("node-body-popover-tearoff-grab-n0001").click();

  const tearoff = page.getByTestId("node-body-tearoff-n0001");
  await expect(tearoff).toBeVisible();
  const editor = page.getByTestId("node-body-tearoff-editor-n0001");
  await editor.click();
  await editor.type("#");
  await editor.press("Space");
  await editor.type("Heading");
  await editor.press("Enter");
  await editor.type("line #berry");
  await editor.press("Enter");
  await editor.type("and #citrus");
  await editor.press("Enter");

  const state = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node ? { body: node.body, tags: node.tags ?? [] } : null;
  });

  expect(state).not.toBeNull();
  if (!state) return;
  expect(state.body.startsWith("# Heading")).toBeTruthy();
  expect(state.tags).toEqual(expect.arrayContaining(["#berry", "#citrus"]));

  const fontFamily = await editor.evaluate((element) => window.getComputedStyle(element).fontFamily);
  expect(fontFamily.toLowerCase()).toContain("georgia");

  const tornOffLineColors = await editor.evaluate((element) => {
    const firstLine = element.querySelector(".cm-line");
    const spans = firstLine ? firstLine.querySelectorAll("span") : [];
    const heading = spans[0];
    const body = spans[1];
    return {
      heading: heading ? window.getComputedStyle(heading).color : null,
      body: body ? window.getComputedStyle(body).color : null
    };
  });
  expect(tornOffLineColors.heading).not.toBeNull();
  expect(tornOffLineColors.body).not.toBeNull();
  expect(tornOffLineColors.heading).not.toBe(tornOffLineColors.body);

  const berryChip = tearoff.locator(".tag-chip", { hasText: "#berry" }).first();
  await expect(berryChip).toContainText("🍓 #berry");
  const berryChipFont = await berryChip.evaluate((element) => window.getComputedStyle(element).fontFamily);
  expect(berryChipFont.toLowerCase()).toContain("monaco");
});

test("double-clicking a node tag chip opens tags inspector with that tag selected", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              tags: ["#alpha"]
            }
          : node
      ),
      styles: [...(store.doc.styles ?? []), { name: "#alpha", props: {} }]
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"] });
  });

  await page.keyboard.press(process.platform === "darwin" ? "Meta+Alt+I" : "Control+Shift+I");
  await page.getByTestId("tag-chip-n0001-0").dblclick();
  await expect(page.getByTestId("inspector-tags")).toBeVisible();
  await expect(page.getByTestId("style-rename-input")).toHaveValue("alpha");
});

test("body popup and tear-off show style explanation popovers from the question-mark button", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      styles: [...(store.doc.styles ?? []), { name: "#alpha", props: { bg: "#22c55e", titleFont: "Monaco" } }],
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              tags: ["#alpha"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  await openBodyPopover(page, "n0001");
  await page.getByTestId("node-body-popover-explain-button-n0001").click();
  await expect(page.getByTestId("node-body-popover-explain-panel-n0001")).toBeVisible();

  await page.getByTestId("node-body-popover-tearoff-grab-n0001").click();
  const tearoff = page.getByTestId("node-body-tearoff-n0001");
  await expect(tearoff).toBeVisible();
  await page.getByTestId("node-body-tearoff-explain-button-n0001").click();
  await expect(page.getByTestId("node-body-tearoff-explain-panel-n0001")).toBeVisible();
});

test("node tag row uses ellipsis when tags overflow", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              width: 120,
              tags: ["#alphabet", "#bravo", "#charlie"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  await expect(page.getByTestId("node-tags-n0001")).toContainText("…");
  await expect(page.getByTestId("node-tags-n0001")).not.toContainText("#bravo");
});

test("double-clicking inspector node tag chip opens tags inspector", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              tags: ["#focus"]
            }
          : node
      ),
      styles: [...(store.doc.styles ?? []), { name: "#focus", props: {} }]
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"] });
  });

  await page.getByTestId("inspector-mode-node").click();
  await page.locator(".inspector-node-tags-row .tag-chip").first().dblclick();
  await expect(page.getByTestId("inspector-tags")).toBeVisible();
  await expect(page.getByTestId("style-rename-input")).toHaveValue("focus");
});

test("tag chips can be reordered and deleted", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              width: 360,
              tags: ["#alpha", "#beta", "#gamma"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const chip0 = page.getByTestId("tag-chip-n0001-0");
  const chip2 = page.getByTestId("tag-chip-n0001-2");

  const b0 = await chip0.boundingBox();
  const b2 = await chip2.boundingBox();
  expect(b0).not.toBeNull();
  expect(b2).not.toBeNull();
  if (!b0 || !b2) return;
  await page.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2);
  await page.mouse.down();
  await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2);
  await page.mouse.up();

  let tags = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node?.tags ?? [];
  });
  expect(tags).toEqual(["#beta", "#gamma", "#alpha"]);

  await page.getByTestId("tag-chip-n0001-1").click();
  await page.keyboard.press("Delete");

  tags = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node?.tags ?? [];
  });
  expect(tags).toEqual(["#beta", "#alpha"]);
});

test("inspector tag chips can be reordered by dragging", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              tags: ["#one", "#two", "#three"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"] });
  });

  await page.getByTestId("inspector-mode-node").click();
  const chips = page.locator(".inspector-node-tags-row .tag-chip");
  const chip0 = chips.nth(0);
  const chip2 = chips.nth(2);
  const b0 = await chip0.boundingBox();
  const b2 = await chip2.boundingBox();
  expect(b0).not.toBeNull();
  expect(b2).not.toBeNull();
  if (!b0 || !b2) return;
  await page.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2);
  await page.mouse.down();
  await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2);
  await page.mouse.up();

  const tags = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node?.tags ?? [];
  });
  expect(tags).toEqual(["#two", "#three", "#one"]);
});

test("tag popover drag keeps order stable until drop", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              width: 360,
              tags: ["#one", "#two", "#three", "#four"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"] });
  });

  await openBodyPopover(page, "n0001");
  const assigned = page.getByTestId("node-tag-popover-assigned-n0001");
  await expect(assigned).toBeVisible();
  const chips = assigned.locator(".node-tag-popover-chip");
  await expect(chips).toHaveCount(4);

  const first = await chips.nth(0).boundingBox();
  const third = await chips.nth(2).boundingBox();
  expect(first).not.toBeNull();
  expect(third).not.toBeNull();
  if (!first || !third) return;

  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(third.x + third.width / 2, third.y + third.height / 2);

  const duringTags = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node?.tags ?? [];
  });
  expect(duringTags).toEqual(["#one", "#two", "#three", "#four"]);

  await page.mouse.up();

  const afterTags = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node?.tags ?? [];
  });
  expect(afterTags).toEqual(["#two", "#three", "#one", "#four"]);
});

test("double-click node opens body popover with tag picker", async ({ page }) => {
  await page.goto("/");

  await openBodyPopover(page, "n0001");
  await expect(page.getByTestId("node-tag-picker-n0001")).toBeVisible();
});

test("body popover keeps tag input visible when assigned tags wrap", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    window.__MNC_STORE__?.setState({
      doc: {
        ...store.doc,
        nodes: store.doc.nodes.map((node) =>
          node.id === "n0001"
            ? {
                ...node,
                width: 260,
                tags: ["#blue", "#jesse", "#wish", "#done", "#dance", "#fish", "#willow", "#question", "#kool", "#extra"]
              }
            : node
        )
      },
      selectedIds: ["n0001"]
    });
  });

  await openBodyPopover(page, "n0001");

  const geometry = await page.evaluate(() => {
    const popover = document.querySelector<HTMLElement>('[data-testid="node-body-popover-n0001"]');
    const input = document.querySelector<HTMLElement>('[data-testid="node-tag-popover-input-n0001"]');
    if (!popover || !input) return null;
    const popoverRect = popover.getBoundingClientRect();
    const inputRect = input.getBoundingClientRect();
    return {
      popoverBottom: popoverRect.bottom,
      inputBottom: inputRect.bottom
    };
  });

  expect(geometry).not.toBeNull();
  if (!geometry) return;
  expect(geometry.inputBottom).toBeLessThanOrEqual(geometry.popoverBottom - 8);
});

test("body popover tag suggestions stay attached to input while canvas pans", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const existing = new Set((store.doc.styles ?? []).map((style) => style.name));
    const extras = ["#blue", "#dance"]
      .filter((tag) => !existing.has(tag))
      .map((tag) => ({ name: tag, props: {} as Record<string, string> }));
    window.__MNC_STORE__?.setState({
      doc: {
        ...store.doc,
        styles: [...(store.doc.styles ?? []), ...extras]
      },
      selectedIds: ["n0001"]
    });
  });

  await openBodyPopover(page, "n0001");
  const input = page.getByTestId("node-tag-popover-input-n0001");
  await input.fill("d");
  const options = page.getByTestId("node-tag-popover-options-n0001");
  await expect(options).toBeVisible();

  const before = await page.evaluate(() => {
    const input = document.querySelector<HTMLElement>('[data-testid="node-tag-popover-input-n0001"]');
    const options = document.querySelector<HTMLElement>('[data-testid="node-tag-popover-options-n0001"]');
    if (!input || !options) return null;
    const inputRect = input.getBoundingClientRect();
    const optionsRect = options.getBoundingClientRect();
    return {
      dx: Math.round(optionsRect.left - inputRect.left),
      dy: Math.round(optionsRect.top - inputRect.bottom)
    };
  });

  expect(before).not.toBeNull();
  if (!before) return;

  const canvas = page.getByTestId("canvas-root");
  await canvas.hover({ position: { x: 700, y: 350 } });
  await canvas.dispatchEvent("wheel", { deltaX: 120, deltaY: 60 });

  await expect
    .poll(async () => {
      return page.evaluate(() => {
        const input = document.querySelector<HTMLElement>('[data-testid="node-tag-popover-input-n0001"]');
        const options = document.querySelector<HTMLElement>('[data-testid="node-tag-popover-options-n0001"]');
        if (!input || !options) return null;
        const inputRect = input.getBoundingClientRect();
        const optionsRect = options.getBoundingClientRect();
        return {
          dx: Math.round(optionsRect.left - inputRect.left),
          dy: Math.round(optionsRect.top - inputRect.bottom)
        };
      });
    })
    .toEqual(before);
});

test("body popover tag picker creates a new tag", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    window.__MNC_STORE__?.setState({
      doc: {
        ...store.doc,
        nodes: store.doc.nodes.map((node) =>
          node.id === "n0001"
            ? {
                ...node,
                width: 260,
                tags: []
              }
            : node
        )
      },
      selectedIds: ["n0001"]
    });
  });

  await openBodyPopover(page, "n0001");
  const input = page.getByTestId("node-tag-popover-input-n0001");
  await expect(input).toBeVisible();
  await input.fill("fresh");
  await input.press("Enter");

  const tags = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === "n0001");
    return node?.tags ?? [];
  });
  expect(tags).toContain("#fresh");
});

test("overflow keeps ellipsis in node tag row while body popover shows hidden assigned tags", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    window.__MNC_STORE__?.setState({
      doc: {
        ...store.doc,
        nodes: store.doc.nodes.map((node) =>
          node.id === "n0001"
            ? {
                ...node,
                width: 130,
                tags: ["#alpha", "#bravo", "#charlie"]
              }
            : node
        )
      }
    });
  });

  await openBodyPopover(page, "n0001");
  await expect(page.getByTestId("node-tag-popover-assigned-n0001")).toContainText("#charlie");
});
