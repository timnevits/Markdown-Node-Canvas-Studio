import { expect, test } from "@playwright/test";

test("double-click create enters inline title edit and node scales with typing", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.removeItem("mnc:lastSaved");
  });
  await page.goto("/");

  const initialNodeCount = await page.evaluate(() => window.__MNC_STORE__?.getState().doc.nodes.length ?? 0);
  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 300, y: 260 }, clickCount: 2 });

  await expect
    .poll(async () => page.evaluate(() => window.__MNC_STORE__?.getState().doc.nodes.length ?? 0))
    .toBe(initialNodeCount + 1);

  const newNodeId = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null);
  expect(newNodeId).not.toBeNull();
  if (!newNodeId) return;

  const editor = page.getByTestId(`node-title-editor-${newNodeId}`);
  await expect(editor).toBeVisible();
  await expect(editor).toBeFocused();

  const initialRect = await page.evaluate((nodeId) => {
    const node = document.querySelector(`[data-testid="node-${nodeId}"]`) as HTMLElement | null;
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  }, newNodeId);

  expect(initialRect).not.toBeNull();
  if (!initialRect) return;
  expect(initialRect.width).toBeLessThanOrEqual(170);
  expect(initialRect.height).toBeLessThanOrEqual(70);

  await editor.fill("Left Node");
  await editor.fill(
    "Left Node with a much longer title that should scale in both dimensions to keep readability balanced"
  );

  const duringEditRect = await page.evaluate((nodeId) => {
    const node = document.querySelector(`[data-testid="node-${nodeId}"]`) as HTMLElement | null;
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  }, newNodeId);
  expect(duringEditRect).not.toBeNull();
  if (!duringEditRect) return;
  expect(duringEditRect.width).toBeGreaterThan(initialRect.width);

  const editorMetrics = await page.evaluate((nodeId) => {
    const editor = document.querySelector(`[data-testid="node-title-editor-${nodeId}"]`) as HTMLTextAreaElement | null;
    if (!editor) return null;
    return {
      clientHeight: editor.clientHeight,
      scrollHeight: editor.scrollHeight,
      clientWidth: editor.clientWidth,
      scrollWidth: editor.scrollWidth
    };
  }, newNodeId);

  expect(editorMetrics).not.toBeNull();
  if (!editorMetrics) return;
  expect(editorMetrics.clientHeight).toBeGreaterThan(26);
  expect(editorMetrics.scrollWidth - editorMetrics.clientWidth).toBeLessThanOrEqual(2);

  await editor.blur();

  const finalRect = await page.evaluate((nodeId) => {
    const node = document.querySelector(`[data-testid="node-${nodeId}"]`) as HTMLElement | null;
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    const label = node.querySelector(".canvas-node-title")?.textContent ?? "";
    return { width: rect.width, height: rect.height, label };
  }, newNodeId);

  expect(finalRect).not.toBeNull();
  if (!finalRect) return;

  expect(finalRect.width).toBeGreaterThan(initialRect.width);
  expect(finalRect.height).toBeGreaterThan(initialRect.height);
  expect(finalRect.label).toContain("Left Node with a much longer title");
});

test("inline node title edit exits on canvas click and node click", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.removeItem("mnc:lastSaved");
  });
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 320, y: 280 }, clickCount: 2 });
  const newNodeId = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null);
  expect(newNodeId).not.toBeNull();
  if (!newNodeId) return;

  const editor = page.getByTestId(`node-title-editor-${newNodeId}`);
  await expect(editor).toBeVisible();

  await canvas.click({ position: { x: 40, y: 40 } });
  await expect(editor).toBeHidden();

  await canvas.click({ position: { x: 520, y: 280 }, clickCount: 2 });
  const secondNodeId = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null);
  expect(secondNodeId).not.toBeNull();
  if (!secondNodeId) return;
  const secondEditor = page.getByTestId(`node-title-editor-${secondNodeId}`);
  await expect(secondEditor).toBeVisible();

  await page.getByTestId(`node-${newNodeId}`).click();
  await expect(secondEditor).toBeHidden();
});

test("shift-enter in inline title editor inserts line break", async ({ page }) => {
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
  await expect(editor).toBeVisible();
  await editor.fill("Line 1");
  await editor.press("Shift+Enter");
  await editor.type("Line 2");
  await editor.blur();

  const title = await page.evaluate((id) => window.__MNC_STORE__?.getState().doc.nodes.find((n) => n.id === id)?.title ?? null, nodeId);
  expect(title).toContain("Line 1\nLine 2");
});

test("editing existing node title does not auto-resize node", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.removeItem("mnc:lastSaved");
  });
  await page.goto("/");

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    const nextDoc = {
      ...state.doc,
      nodes: state.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              width: 260,
              height: 180,
              body:
                "Body preview should stay visible while editing an existing title, rather than getting pushed out immediately."
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  await expect(page.getByTestId("node-body-n0001")).toBeVisible();
  await page.getByTestId("node-n0001").dblclick({ position: { x: 42, y: 24 } });
  const editor = page.getByTestId("node-title-editor-n0001");
  await expect(editor).toBeVisible();
  await expect(page.getByTestId("node-body-n0001")).toBeVisible();

  const before = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((n) => n.id === "n0001");
    return node ? { width: node.width, height: node.height } : null;
  });
  expect(before).not.toBeNull();
  if (!before) return;

  await editor.fill("This is a much longer title that should not resize an existing node when edited inline.");
  await editor.blur();

  const after = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((n) => n.id === "n0001");
    return node ? { width: node.width, height: node.height } : null;
  });

  expect(after).not.toBeNull();
  if (!after) return;
  expect(after.width).toBe(before.width);
  expect(after.height).toBe(before.height);
});

test("pressing enter twice after inline title edit creates a new node below and starts editing", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.removeItem("mnc:lastSaved");
  });
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  const initialCount = await page.evaluate(() => window.__MNC_STORE__?.getState().doc.nodes.length ?? 0);

  await canvas.click({ position: { x: 300, y: 260 }, clickCount: 2 });
  const firstId = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null);
  expect(firstId).not.toBeNull();
  if (!firstId) return;

  const editor = page.getByTestId(`node-title-editor-${firstId}`);
  await expect(editor).toBeVisible();
  await editor.fill("First");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");

  await expect
    .poll(async () => page.evaluate(() => window.__MNC_STORE__?.getState().doc.nodes.length ?? 0))
    .toBe(initialCount + 2);

  const selectedId = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null);
  expect(selectedId).not.toBeNull();
  if (!selectedId) return;
  expect(selectedId).not.toBe(firstId);
  await expect(page.getByTestId(`node-title-editor-${selectedId}`)).toBeVisible();
});

test("new-node inline title autosize respects larger title font size", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const styles = [...(store.doc.styles ?? [])];
    const idx = styles.findIndex((s) => s.name === "#default");
    if (idx >= 0) {
      styles[idx] = { ...styles[idx], props: { ...styles[idx].props, titleFontSize: "28" } };
    }
    window.__MNC_STORE__?.setState({ doc: { ...store.doc, styles } });
  });

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 300, y: 260 }, clickCount: 2 });
  const nodeId = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null);
  expect(nodeId).not.toBeNull();
  if (!nodeId) return;

  const editor = page.getByTestId(`node-title-editor-${nodeId}`);
  await editor.fill("A larger font title that should auto-size correctly across lines");

  const metrics = await page.evaluate((id) => {
    const e = document.querySelector(`[data-testid="node-title-editor-${id}"]`) as HTMLTextAreaElement | null;
    return e ? { clientHeight: e.clientHeight, scrollHeight: e.scrollHeight } : null;
  }, nodeId);
  expect(metrics).not.toBeNull();
  if (!metrics) return;
  expect(metrics.scrollHeight - metrics.clientHeight).toBeLessThanOrEqual(2);
});

test("new-node inline autosize does not shrink during editing, and blur may rebalance size", async ({ page }) => {
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 340, y: 300 }, clickCount: 2 });
  const nodeId = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null);
  expect(nodeId).not.toBeNull();
  if (!nodeId) return;

  const editor = page.getByTestId(`node-title-editor-${nodeId}`);
  await expect(editor).toBeVisible();
  await editor.fill("This is a much longer title that should grow the node while typing");

  const grown = await page.evaluate((id) => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === id);
    return node ? { width: node.width, height: node.height } : null;
  }, nodeId);
  expect(grown).not.toBeNull();
  if (!grown) return;

  for (let i = 0; i < 46; i += 1) {
    await editor.press("Backspace");
  }

  const duringEdit = await page.evaluate((id) => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === id);
    return node ? { width: node.width, height: node.height } : null;
  }, nodeId);
  expect(duringEdit).not.toBeNull();
  if (!duringEdit) return;
  expect(duringEdit.width).toBeGreaterThanOrEqual(grown.width);
  expect(duringEdit.height).toBeGreaterThanOrEqual(grown.height);

  await editor.blur();
  const afterBlur = await page.evaluate((id) => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === id);
    return node ? { width: node.width, height: node.height } : null;
  }, nodeId);
  expect(afterBlur).not.toBeNull();
  if (!afterBlur) return;
  expect(afterBlur.width).toBeGreaterThan(0);
  expect(afterBlur.height).toBeGreaterThan(0);
});

test("inline title tag suggestions open on bare # at start and after whitespace", async ({ page }) => {
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 330, y: 270 }, clickCount: 2 });
  const nodeId = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null);
  expect(nodeId).not.toBeNull();
  if (!nodeId) return;

  const editor = page.getByTestId(`node-title-editor-${nodeId}`);
  await expect(editor).toBeVisible();

  await editor.fill("#");
  const inlinePopover = page.locator(`[data-testid="node-${nodeId}"] [data-testid="tag-suggestions-inline"]`);
  await expect(inlinePopover).toBeVisible();

  await editor.fill("This #");
  await expect(inlinePopover).toBeVisible();
});

test("inline title tag suggestion commits highlighted option on Enter", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const tags = ["#canary", "#cat"];
    const existing = new Set((store.doc.styles ?? []).map((style) => style.name));
    const extra = tags.filter((tag) => !existing.has(tag)).map((tag) => ({ name: tag, props: {} as Record<string, string> }));
    const nextDoc = {
      ...store.doc,
      styles: [...(store.doc.styles ?? []), ...extra]
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 350, y: 290 }, clickCount: 2 });
  const nodeId = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null);
  expect(nodeId).not.toBeNull();
  if (!nodeId) return;

  const editor = page.getByTestId(`node-title-editor-${nodeId}`);
  await editor.fill("Task #ca");

  const inlinePopover = page.locator(`[data-testid="node-${nodeId}"] [data-testid="tag-suggestions-inline"]`);
  await expect(inlinePopover).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await canvas.click({ position: { x: 30, y: 30 } });

  const state = await page.evaluate((id) => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === id);
    return node ? { title: node.title, tags: node.tags ?? [] } : null;
  }, nodeId);

  expect(state).not.toBeNull();
  if (!state) return;
  expect(state.tags).toContain("#canary");
  expect(state.title).toBe("Task");
});

test("double-clicking empty-title node enters inline title edit", async ({ page }) => {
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
                title: ""
              }
            : node
        )
      }
    });
  });

  const node = page.getByTestId("node-n0001");
  await node.dblclick({ position: { x: 70, y: 80 } });
  await expect(page.getByTestId("node-title-editor-n0001")).toBeVisible();
  await expect(page.getByTestId("node-body-popover-n0001")).toHaveCount(0);
});

test("new-node autosize avoids immediate width jump right after wrap", async ({ page }) => {
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 360, y: 320 }, clickCount: 2 });
  const nodeId = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null);
  expect(nodeId).not.toBeNull();
  if (!nodeId) return;

  const editor = page.getByTestId(`node-title-editor-${nodeId}`);
  await expect(editor).toBeVisible();
  await editor.type("This is a new no");

  const before = await page.evaluate((id) => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === id);
    return node ? { width: node.width, height: node.height } : null;
  }, nodeId);
  expect(before).not.toBeNull();
  if (!before) return;

  await editor.type("t");
  const afterWrap = await page.evaluate((id) => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === id);
    return node ? { width: node.width, height: node.height } : null;
  }, nodeId);
  expect(afterWrap).not.toBeNull();
  if (!afterWrap) return;
  expect(afterWrap.height).toBeGreaterThanOrEqual(before.height);

  await editor.type("e");
  const afterNextChar = await page.evaluate((id) => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((entry) => entry.id === id);
    return node ? { width: node.width, height: node.height } : null;
  }, nodeId);
  expect(afterNextChar).not.toBeNull();
  if (!afterNextChar) return;
  expect(afterNextChar.width).toBeLessThanOrEqual(afterWrap.width + 16);
});
