import { expect, test } from "@playwright/test";

test("node tab allows manual inspector resize, snaps on other tabs, and restores previous node width", async ({ page }) => {
  await page.goto("/");

  const pane = page.getByTestId("inspector-pane");
  const nodeTab = page.getByTestId("inspector-mode-node");
  const documentTab = page.getByRole("tab", { name: "Document" });

  await nodeTab.click();
  const initial = await pane.boundingBox();
  expect(initial).not.toBeNull();
  if (!initial) return;

  const handle = page.getByTestId("inspector-resize-handle");
  const hb = await handle.boundingBox();
  expect(hb).not.toBeNull();
  if (!hb) return;

  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x - 120, hb.y + hb.height / 2);
  await page.mouse.up();

  const resized = await pane.boundingBox();
  expect(resized).not.toBeNull();
  if (!resized) return;
  expect(resized.width).toBeGreaterThan(initial.width + 80);

  await documentTab.click();

  await expect
    .poll(async () => {
      const box = await pane.boundingBox();
      return box ? Math.round(box.width) : 0;
    })
    .toBe(360);

  await nodeTab.click();

  await expect
    .poll(async () => {
      const box = await pane.boundingBox();
      return box ? Math.round(box.width) : 0;
    })
    .toBe(Math.round(resized.width));
});

test("inspector tab selector remains fixed width when node inspector pane resizes", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("inspector-mode-node").click();
  const tabs = page.locator(".inspector-tabs");
  const initial = await tabs.boundingBox();
  expect(initial).not.toBeNull();
  if (!initial) return;

  const handle = page.getByTestId("inspector-resize-handle");
  const hb = await handle.boundingBox();
  expect(hb).not.toBeNull();
  if (!hb) return;

  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x - 160, hb.y + hb.height / 2);
  await page.mouse.up();

  const after = await tabs.boundingBox();
  expect(after).not.toBeNull();
  if (!after) return;
  expect(Math.abs(after.width - initial.width)).toBeLessThanOrEqual(2);
});

test("inspector pane stays fixed while wheel-panning canvas", async ({ page }) => {
  await page.goto("/");

  const pane = page.getByTestId("inspector-pane");
  const canvas = page.getByTestId("canvas-root");
  const before = await pane.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;

  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  if (!canvasBox) return;

  await page.mouse.move(canvasBox.x + 120, canvasBox.y + 120);
  for (let i = 0; i < 8; i += 1) {
    await page.mouse.wheel(0, 140);
  }

  const after = await pane.boundingBox();
  expect(after).not.toBeNull();
  if (!after) return;

  expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
});

test("inspector pane toggles via platform shortcut", async ({ page }) => {
  await page.goto("/");

  const pane = page.getByTestId("inspector-pane");
  await expect(pane).toBeVisible();
  const shortcut = process.platform === "darwin" ? "Meta+Alt+KeyI" : "Control+Shift+KeyI";

  await page.keyboard.press(shortcut);
  await expect(pane).toHaveCount(0);

  await page.keyboard.press(shortcut);
  await expect(pane).toBeVisible();
});

test("document preview toggles hide node text/tags/corner and persist via canonical roundtrip", async ({ page }) => {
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
              title: "Preview Node",
              body: "Visible body preview before toggle.",
              width: 280,
              height: 140,
              tags: ["#one", "#two"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  await expect(page.getByTestId("node-body-n0001")).toBeVisible();
  await expect(page.getByTestId("node-tags-n0001").locator(".tag-chip")).toHaveCount(2);
  await expect(page.getByTestId("node-resize-n0001")).toHaveCSS("opacity", "1");

  await page.getByRole("tab", { name: "Document" }).click();
  await page.getByTestId("doc-hide-tag-preview").check();
  await page.getByTestId("doc-hide-text-preview").check();
  await page.getByTestId("doc-hide-resize-corner").check();
  await page.getByTestId("doc-show-line-breaks-in-text-preview").check();

  await expect(page.getByTestId("node-body-n0001")).toHaveCount(0);
  await expect(page.getByTestId("node-tags-n0001").locator(".tag-chip")).toHaveCount(0);
  await expect(page.getByTestId("node-resize-n0001")).toHaveCSS("opacity", "0");

  const state = await page.evaluate(() => window.__MNC_STORE__?.getState().doc.documentState ?? null);
  expect(state).toEqual({
    hideTagPreview: true,
    hideTextPreview: true,
    hideResizeCorner: true,
    showLineBreaksInTextPreview: true
  });
});

test("document line break preview toggle preserves body line breaks in nodes", async ({ page }) => {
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
              title: "Preview Node",
              body: "First line\nSecond line",
              width: 280,
              height: 180
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const before = await page.evaluate(() => {
    const preview = document.querySelector<HTMLElement>('[data-testid="node-body-n0001"]');
    if (!preview) return null;
    return window.getComputedStyle(preview).whiteSpace;
  });
  expect(before).toBe("normal");

  await page.getByRole("tab", { name: "Document" }).click();
  await page.getByTestId("doc-show-line-breaks-in-text-preview").check();

  const after = await page.evaluate(() => {
    const preview = document.querySelector<HTMLElement>('[data-testid="node-body-n0001"]');
    if (!preview) return null;
    return {
      whiteSpace: window.getComputedStyle(preview).whiteSpace,
      text: preview.textContent
    };
  });

  expect(after).toEqual({
    whiteSpace: "pre-line",
    text: "First line\nSecond line"
  });
});

test("body-link edges are contextual by default and can be always shown from the document inspector", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    window.__MNC_STORE__?.setState({
      selectedIds: [],
      selectedEdgeId: null,
      doc: {
        title: "Body Links",
        versionMajor: 0,
        versionMinor: 3,
        raw: "",
        documentState: {},
        styles: [],
        rules: [],
        nodes: [
          {
            id: "n0001",
            title: "Source",
            body: "Follow [[Target]]",
            x: 80,
            y: 80,
            width: 260,
            height: 140,
            tags: []
          },
          {
            id: "n0002",
            title: "Target",
            body: "",
            x: 420,
            y: 160,
            width: 220,
            height: 120,
            tags: []
          }
        ],
        edges: []
      }
    });
  });

  await expect(page.getByTestId("edge-n0001-n0002")).toHaveCount(0);

  await page.evaluate(() => window.__MNC_STORE__?.getState().selectSingle("n0001"));
  const contextualEdge = page.getByTestId("edge-n0001-n0002");
  await expect(contextualEdge).toBeVisible();
  await expect(contextualEdge).toHaveAttribute("stroke-dasharray", "8 7");

  await page.evaluate(() => window.__MNC_STORE__?.getState().clearSelection());
  await expect(contextualEdge).toHaveCount(0);

  await page.getByRole("tab", { name: "Document" }).click();
  await page.getByTestId("doc-always-show-body-links").check();
  await expect(contextualEdge).toBeVisible();
  await expect(contextualEdge).toHaveAttribute("stroke-dasharray", "8 7");
});

test("inspector body editor styles resolved and unresolved wiki links and cmd-click jumps to the target node", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    window.__MNC_STORE__?.setState({
      selectedIds: ["n0001"],
      selectedEdgeId: null,
      doc: {
        title: "Wiki Links",
        versionMajor: 0,
        versionMinor: 3,
        raw: "",
        documentState: {},
        styles: [],
        rules: [],
        nodes: [
          {
            id: "n0001",
            title: "Source",
            body: "Go to [[Target]] and later [[Missing Scene]]",
            x: 80,
            y: 80,
            width: 260,
            height: 140,
            tags: []
          },
          {
            id: "n0002",
            title: "Target",
            body: "",
            x: 520,
            y: 220,
            width: 220,
            height: 120,
            tags: []
          }
        ],
        edges: []
      }
    });
  });

  await page.getByTestId("inspector-mode-node").click();
  await expect(page.locator("[data-testid='inspector-body'] .cm-wiki-link-resolved")).toHaveCount(1);
  await expect(page.locator("[data-testid='inspector-body'] .cm-wiki-link-unresolved")).toHaveCount(1);

  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await page.locator("[data-testid='inspector-body'] .cm-wiki-link-resolved").click({ modifiers: [modifier] });

  await expect
    .poll(async () => page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds ?? []))
    .toEqual(["n0002"]);
});

test("inspector body editor autocompletes wiki links and can create a missing target node", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    window.__MNC_STORE__?.setState({
      selectedIds: ["n0001"],
      selectedEdgeId: null,
      doc: {
        title: "Wiki Picker",
        versionMajor: 0,
        versionMinor: 3,
        raw: "",
        documentState: {},
        styles: [],
        rules: [],
        nodes: [
          {
            id: "n0001",
            title: "Source",
            body: "",
            x: 80,
            y: 80,
            width: 260,
            height: 140,
            tags: []
          },
          {
            id: "n0002",
            title: "Target",
            body: "",
            x: 520,
            y: 220,
            width: 220,
            height: 120,
            tags: []
          }
        ],
        edges: []
      }
    });
  });

  await page.getByTestId("inspector-mode-node").click();
  await page.getByTestId("inspector-body").click();
  await page.keyboard.type("[[Tar");
  await expect(page.getByTestId("wiki-link-suggestions-inspector")).toContainText("Target");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("wiki-link-suggestions-inspector")).toBeHidden();

  await expect
    .poll(async () => page.evaluate(() => window.__MNC_STORE__?.getState().doc.nodes.find((node) => node.id === "n0001")?.body ?? ""))
    .toBe("[[Target]]");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    store.setNodeBody("n0001", "");
  });

  await page.getByTestId("inspector-body").click();
  await page.keyboard.type("[[New Scene");
  await expect(page.getByTestId("wiki-link-suggestions-inspector")).toContainText('Create node "New Scene"');
  await page.mouse.click(30, 30);
  await expect(page.getByTestId("wiki-link-suggestions-inspector")).toBeHidden();

  await page.getByTestId("inspector-body").click();
  await page.keyboard.type("[[New Scene");
  await expect(page.getByTestId("wiki-link-suggestions-inspector")).toContainText('Create node "New Scene"');
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("wiki-link-suggestions-inspector")).toBeHidden();

  await expect
    .poll(async () => page.evaluate(() => window.__MNC_STORE__?.getState().doc.nodes.some((node) => node.title === "New Scene")))
    .toBe(true);
  await expect
    .poll(async () => page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds ?? []))
    .toEqual(["n0001"]);
});

test("node style explanation shows non-default source tags and jumps to tags inspector", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextStyles = [...(store.doc.styles ?? [])];
    const defaultIndex = nextStyles.findIndex((style) => style.name === "#default");
    if (defaultIndex >= 0) {
      nextStyles[defaultIndex] = {
        ...nextStyles[defaultIndex],
        props: { ...nextStyles[defaultIndex].props, bg: "#ffffff", titleFont: "Georgia" }
      };
    }
    nextStyles.push({ name: "#green", props: { bg: "#22c55e" } });
    nextStyles.push({ name: "#corner", props: { titleFont: "Monaco" } });
    nextStyles.push({ name: "#cat", props: { borderStyle: "dashed" } });
    const nextDoc = {
      ...store.doc,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              tags: ["#green", "#corner", "#cat"]
            }
          : node
      ),
      styles: nextStyles
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"] });
  });

  await page.getByTestId("inspector-mode-node").click();
  await page.getByTestId("inspector-node-explain-button").click();

  const panel = page.getByTestId("inspector-node-explain-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Background");
  await expect(panel).toContainText("Title Font");
  await expect(panel).toContainText("Border Style");
  await expect(panel).toContainText("#green");
  await expect(panel).toContainText("#corner");
  await expect(panel).toContainText("#cat");
  await expect(panel).not.toContainText("#default");

  await panel.getByRole("button", { name: "#corner" }).first().click();
  await expect(page.getByTestId("inspector-mode-style")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("style-rename-input")).toHaveValue("corner");
});

test("tags inspector can apply the selected tag to all selected nodes", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: [
        { id: "n0001", title: "A", body: "", x: 120, y: 140, width: 180, height: 120, tags: [] },
        { id: "n0002", title: "B", body: "", x: 420, y: 140, width: 180, height: 120, tags: [] }
      ],
      edges: [],
      styles: [
        ...(store.doc.styles ?? []),
        { name: "#bulk", props: {} }
      ]
    };
    window.__MNC_STORE__?.setState({
      doc: nextDoc,
      selectedIds: ["n0001", "n0002"],
      selectedEdgeId: null
    });
  });

  await page.getByRole("tab", { name: "Tags" }).click();
  await page.getByTestId("style-tag-trigger").click();
  await page.getByRole("button", { name: "#bulk" }).click();
  await page.getByTestId("style-apply-tag").click();

  const tags = await page.evaluate(() =>
    (window.__MNC_STORE__?.getState().doc.nodes ?? []).map((node) => ({ id: node.id, tags: node.tags ?? [] }))
  );

  expect(tags).toEqual([
    { id: "n0001", tags: ["#bulk"] },
    { id: "n0002", tags: ["#bulk"] }
  ]);
});

test("tags inspector can remove the selected tag from all selected nodes", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: [
        { id: "n0001", title: "A", body: "", x: 120, y: 140, width: 180, height: 120, tags: ["#bulk"] },
        { id: "n0002", title: "B", body: "", x: 420, y: 140, width: 180, height: 120, tags: ["#bulk"] }
      ],
      edges: [],
      styles: [
        ...(store.doc.styles ?? []).filter((style) => style.name !== "#bulk"),
        { name: "#bulk", props: {} }
      ]
    };
    window.__MNC_STORE__?.setState({
      doc: nextDoc,
      selectedIds: ["n0001", "n0002"],
      selectedEdgeId: null
    });
  });

  await page.getByRole("tab", { name: "Tags" }).click();
  await page.getByTestId("style-tag-trigger").click();
  await page.getByRole("button", { name: "#bulk" }).click();
  await page.getByTestId("style-remove-tag-from-selected").click();

  const tags = await page.evaluate(() =>
    (window.__MNC_STORE__?.getState().doc.nodes ?? []).map((node) => ({ id: node.id, tags: node.tags ?? [] }))
  );

  expect(tags).toEqual([
    { id: "n0001", tags: [] },
    { id: "n0002", tags: [] }
  ]);
});

test("deleting an in-use tag requires confirmation and removes it from all nodes", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: [
        { id: "n0001", title: "A", body: "", x: 120, y: 140, width: 180, height: 120, tags: ["#bulk"] },
        { id: "n0002", title: "B", body: "", x: 420, y: 140, width: 180, height: 120, tags: ["#bulk"] }
      ],
      edges: [],
      styles: [
        ...(store.doc.styles ?? []).filter((style) => style.name !== "#bulk"),
        { name: "#bulk", props: { bg: "#ff0000" } }
      ]
    };
    window.__MNC_STORE__?.setState({
      doc: nextDoc,
      selectedIds: ["n0001"],
      selectedEdgeId: null
    });
  });

  await page.getByRole("tab", { name: "Tags" }).click();
  await page.getByTestId("style-tag-trigger").click();
  await page.getByRole("button", { name: "#bulk" }).click();

  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("remove the tag from 2 nodes");
    await dialog.accept();
  });
  await page.getByTestId("style-remove-tag").click();

  const result = await page.evaluate(() => ({
    styles: window.__MNC_STORE__?.getState().doc.styles?.map((style) => style.name) ?? [],
    tags: (window.__MNC_STORE__?.getState().doc.nodes ?? []).map((node) => ({ id: node.id, tags: node.tags ?? [] }))
  }));

  expect(result.styles).not.toContain("#bulk");
  expect(result.tags).toEqual([
    { id: "n0001", tags: [] },
    { id: "n0002", tags: [] }
  ]);
});
