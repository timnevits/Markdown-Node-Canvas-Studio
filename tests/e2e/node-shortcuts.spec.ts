import { expect, test, type Locator, type Page } from "@playwright/test";

async function setEditableText(page: Page, locator: Locator, text: string): Promise<void> {
  const tag = await locator.evaluate((element: HTMLElement) => element.tagName.toLowerCase());
  if (tag === "textarea" || tag === "input") {
    await locator.fill(text);
    return;
  }
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  await locator.click();
  await page.keyboard.press(`${mod}+KeyA`);
  await page.keyboard.type(text);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.removeItem("mnc:lastSaved");
  });
});

async function openBodyPopover(page: Page, nodeId = "n0001"): Promise<void> {
  await page.getByTestId(`node-${nodeId}`).dblclick();
  await expect(page.getByTestId(`node-body-popover-${nodeId}`)).toBeVisible();
}

test("delete key removes selected nodes", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("node-n0001").click();
  await page.keyboard.press("Delete");

  const exists = await page.evaluate(() => window.__MNC_STORE__?.getState().doc.nodes.some((node) => node.id === "n0001") ?? true);
  expect(exists).toBe(false);
});

test("tab with single node selected opens inline body editor under node", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("node-n0001").click();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("node-body-editor-n0001")).toBeVisible();
  await expect(page.getByTestId("node-body-editor-n0001")).toBeFocused();
});

test("tab while editing inline title opens inline body editor under node", async ({ page }) => {
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 320, y: 280 }, clickCount: 2 });
  const nodeId = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null);
  expect(nodeId).not.toBeNull();
  if (!nodeId) return;
  await expect(page.getByTestId(`node-title-editor-${nodeId}`)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId(`node-body-editor-${nodeId}`)).toBeVisible();
  await expect(page.getByTestId(`node-body-editor-${nodeId}`)).toBeFocused();
});

test("double-click node opens body editor and link handle is visible on hover", async ({ page }) => {
  await page.goto("/");

  const node = page.getByTestId("node-n0001");
  await node.hover();

  const linkHandle = page.getByTestId("node-link-handle-n0001");
  await expect(linkHandle).toBeVisible();
  await node.dblclick();
  await expect(page.getByTestId("node-body-editor-n0001")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("node-body-popover-n0001")).toHaveCount(0);
});

test("tag popover opens below node, is resizable, and supports drag reorder", async ({ page }) => {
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
              tags: ["#first", "#second", "#third"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const node = page.getByTestId("node-n0001");
  await openBodyPopover(page, "n0001");

  const popover = page.getByTestId("node-body-popover-n0001");
  await expect(popover).toBeVisible();
  await expect(popover).toHaveCSS("resize", "both");
  await expect(page.getByTestId("node-tag-picker-n0001")).toBeVisible();

  const nodeBox = await node.boundingBox();
  const popoverBox = await popover.boundingBox();
  expect(nodeBox).not.toBeNull();
  expect(popoverBox).not.toBeNull();
  if (!nodeBox || !popoverBox) return;
  expect(popoverBox.y).toBeGreaterThan(nodeBox.y + nodeBox.height - 4);

  const chips = popover.locator(".node-tag-popover-assigned .tag-chip");
  await expect(chips).toHaveCount(3);
  const from = chips.nth(2);
  const to = chips.nth(0);
  const fromBox = await from.boundingBox();
  const toBox = await to.boundingBox();
  expect(fromBox).not.toBeNull();
  expect(toBox).not.toBeNull();
  if (!fromBox || !toBox) return;
  await page.mouse.move(fromBox.x + fromBox.width / 2, fromBox.y + fromBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(toBox.x + toBox.width / 2, toBox.y + toBox.height / 2);
  const dragState = await page.evaluate(() => {
    const popupShift = document.querySelectorAll(
      '.node-tag-popover-assigned .tag-chip.shift-left, .node-tag-popover-assigned .tag-chip.shift-right'
    ).length;
    const nodeShift = document.querySelectorAll(
      '.canvas-node-tags .tag-chip.shift-left, .canvas-node-tags .tag-chip.shift-right'
    ).length;
    return { popupShift, nodeShift };
  });
  expect(dragState.popupShift).toBeGreaterThan(0);
  expect(dragState.nodeShift).toBe(0);
  await page.mouse.up();

  const tags = await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    return state?.doc.nodes.find((node) => node.id === "n0001")?.tags ?? [];
  });
  expect(tags).toHaveLength(3);
  expect([...tags].sort()).toEqual(["#first", "#second", "#third"]);
  expect(tags).not.toEqual(["#first", "#second", "#third"]);
  expect(tags.indexOf("#third")).toBeLessThan(tags.indexOf("#second"));
});

test("anchored body editor hides title and tear off keeps titled editor open", async ({ page }) => {
  await page.goto("/");

  await openBodyPopover(page, "n0001");
  await expect(page.getByTestId("node-body-popover-n0001")).toBeVisible();
  await expect(page.getByTestId("node-body-popover-n0001")).toHaveCSS("resize", "both");
  await expect(page.locator('[data-testid="node-body-popover-n0001"] .node-body-popover-header')).toHaveCount(0);

  const grab = page.getByTestId("node-body-popover-tearoff-grab-n0001");
  const box = await grab.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2 + 2);
  await page.mouse.up();
  await expect(page.getByTestId("node-body-popover-n0001")).toHaveCount(0);
  await expect(page.getByTestId("node-body-tearoff-n0001")).toBeVisible();
  await expect(page.getByTestId("node-body-tearoff-n0001")).toContainText("Start");

  await page.getByTestId("canvas-root").click({ position: { x: 8, y: 8 } });
  await expect(page.getByTestId("node-body-tearoff-n0001")).toBeVisible();
  await page.mouse.move(8, 8);
  await expect(page.getByTestId("node-link-handle-n0001")).toHaveCount(0);
});

test("node body preview appears when there is enough room and uses line clamp", async ({ page }) => {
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
              title: "Start",
              body: "This is very long body text that should be shown only when there is room and then truncated with an ellipsis at the end.",
              width: 180,
              height: 58
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  await expect(page.getByTestId("node-body-n0001")).toHaveCount(0);

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              height: 120
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const preview = page.getByTestId("node-body-n0001");
  await expect(preview).toBeVisible();
  const lineClamp = await preview.evaluate((element) =>
    window.getComputedStyle(element).getPropertyValue("-webkit-line-clamp")
  );
  expect(Number.parseInt(lineClamp || "0", 10)).toBeGreaterThan(0);
});

test("node footer shows body indicator ellipsis instead of visible node id", async ({ page }) => {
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
              body: "This node has body text",
              width: 180,
              height: 56
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const indicator = page.locator('[data-testid="node-n0001"] .canvas-node-body-indicator');
  await expect(indicator).toBeVisible();
  await expect(page.locator('[data-testid="node-n0001"] .canvas-node-id')).toHaveCount(0);
});

test("body indicator is hidden when body preview is visible", async ({ page }) => {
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
              body: "Body preview should be visible so the footer indicator should disappear.",
              width: 260,
              height: 160
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  await expect(page.getByTestId("node-body-n0001")).toBeVisible();
  await expect(page.locator('[data-testid="node-n0001"] .canvas-node-body-indicator')).toHaveCount(0);
});

test("body preview is hidden when title is truncated", async ({ page }) => {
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
              title:
                "This title is intentionally very long and should overflow into truncation for this node size",
              body: "Body should not show while the title itself is truncated.",
              width: 260,
              height: 140
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  await expect(page.getByTestId("node-body-n0001")).toHaveCount(0);
  await expect(page.locator('[data-testid="node-n0001"] .canvas-node-body-indicator')).toBeVisible();
});

test("open/save actions are in app menu and removed from inspector toolbar", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("web-menu-bar")).toBeVisible();
  await expect(page.getByTestId("menu-open-file")).toBeAttached();
  await expect(page.getByTestId("menu-save-file")).toBeAttached();
  await expect(page.getByTestId("menu-save-as-file")).toBeAttached();
  await expect(page.getByTestId("open-file")).toHaveCount(0);
  await expect(page.getByTestId("save-file")).toHaveCount(0);
});

test("node tag row stays right-aligned and shows body indicator when body is hidden", async ({ page }) => {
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
              tags: ["#default", "#a", "#b"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const row = page.getByTestId("node-tags-n0001");
  await expect(row).toBeVisible();
  await expect(row).toHaveCSS("justify-content", "flex-end");
  await expect(page.locator('[data-testid="node-n0001"] .canvas-node-body-indicator')).toHaveCount(0);

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              body: "Body is present",
              width: 180,
              height: 56,
              tags: ["#default", "#a", "#b"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  await expect(row).toHaveCSS("justify-content", "flex-end");
  await expect(page.locator('[data-testid="node-n0001"] .canvas-node-body-indicator')).toBeVisible();
});

test("title and body editors trim leading and trailing whitespace on blur", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("node-n0001").click();
  const title = page.getByTestId("inspector-title");
  const body = page.getByTestId("inspector-body");
  const canvas = page.getByTestId("canvas-root");

  await title.fill("   Trimmed Title   ");
  await canvas.click({ position: { x: 40, y: 40 } });
  await expect
    .poll(async () => page.evaluate(() => window.__MNC_STORE__?.getState().doc.nodes.find((node) => node.id === "n0001")?.title ?? null))
    .toBe("Trimmed Title");

  await page.getByTestId("node-n0001").click();
  await setEditableText(page, body, "   Trimmed Body   ");
  await body.evaluate((element) => (element as HTMLElement).blur());
  await canvas.click({ position: { x: 48, y: 48 } });
  await expect
    .poll(async () => page.evaluate(() => window.__MNC_STORE__?.getState().doc.nodes.find((node) => node.id === "n0001")?.body ?? null))
    .toBe("Trimmed Body");
});

test("cut copy paste work in inspector title and body editors", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("node-n0001").click();
  const title = page.getByTestId("inspector-title");
  const body = page.getByTestId("inspector-body");
  const mod = process.platform === "darwin" ? "Meta" : "Control";

  await title.fill("Clipboard Title");
  await title.press(`${mod}+KeyA`);
  await title.press(`${mod}+KeyC`);
  await title.fill("");
  await title.press(`${mod}+KeyV`);
  await expect(title).toHaveValue("Clipboard Title");

  await setEditableText(page, body, "Clipboard Body");
  await expect
    .poll(async () => page.evaluate(() => window.__MNC_STORE__?.getState().doc.nodes.find((node) => node.id === "n0001")?.body ?? null))
    .toBe("Clipboard Body");
  await body.press(`${mod}+KeyA`);
  await body.press(`${mod}+KeyX`);
  await expect
    .poll(async () => page.evaluate(() => window.__MNC_STORE__?.getState().doc.nodes.find((node) => node.id === "n0001")?.body ?? null))
    .toBe("");
  await body.press(`${mod}+KeyV`);
  await expect
    .poll(async () => page.evaluate(() => window.__MNC_STORE__?.getState().doc.nodes.find((node) => node.id === "n0001")?.body ?? null))
    .toBe("Clipboard Body");
});
