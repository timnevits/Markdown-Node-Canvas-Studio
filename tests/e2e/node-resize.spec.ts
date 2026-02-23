import { expect, test } from "@playwright/test";

test("dragging bottom-right handle resizes node", async ({ page }) => {
  await page.goto("/");

  const nodeId = "n0001";
  const before = await page.evaluate((id) => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((n) => n.id === id);
    return node ? { width: node.width, height: node.height } : null;
  }, nodeId);

  expect(before).not.toBeNull();
  if (!before) return;

  const handle = page.getByTestId(`node-resize-${nodeId}`);
  await expect(handle).toBeVisible();

  const box = await handle.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 70, box.y + box.height / 2 + 40);
  await page.mouse.up();

  const after = await page.evaluate((id) => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((n) => n.id === id);
    return node ? { width: node.width, height: node.height } : null;
  }, nodeId);

  expect(after).not.toBeNull();
  if (!after) return;
  expect(after.width).toBeGreaterThan(before.width);
  expect(after.height).toBeGreaterThan(before.height);

  const afterRelease = await page.evaluate((id) => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((n) => n.id === id);
    return node ? { width: node.width, height: node.height } : null;
  }, nodeId);

  await page.mouse.move(box.x + box.width / 2 + 170, box.y + box.height / 2 + 140);

  const movedWithoutDrag = await page.evaluate((id) => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((n) => n.id === id);
    return node ? { width: node.width, height: node.height } : null;
  }, nodeId);

  expect(afterRelease).not.toBeNull();
  expect(movedWithoutDrag).not.toBeNull();
  if (!afterRelease || !movedWithoutDrag) return;
  expect(movedWithoutDrag.width).toBe(afterRelease.width);
  expect(movedWithoutDrag.height).toBe(afterRelease.height);
});

test("resizing can shrink below full title height while preserving minimum node size", async ({ page }) => {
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
              title: "A fairly long title that wraps to multiple lines and needs room",
              body: "Body exists",
              tags: ["#default", "#alpha"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const handle = page.getByTestId("node-resize-n0001");
  const box = await handle.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 180, box.y - 220);
  await page.mouse.up();

  const after = await page.evaluate(() => {
    const node = window.__MNC_STORE__?.getState().doc.nodes.find((n) => n.id === "n0001");
    return node ? { width: node.width, height: node.height } : null;
  });

  expect(after).not.toBeNull();
  if (!after) return;
  expect(after.width).toBeGreaterThanOrEqual(120);
  expect(after.height).toBeGreaterThanOrEqual(54);
});

test("long title and body are visually clipped inside node bounds", async ({ page }) => {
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
              width: 180,
              height: 120,
              title: "This title is intentionally very long and should be clamped with an ellipsis when space runs out.",
              body: "This body is also very long and should never render outside of the node bounds."
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const clipped = await page.evaluate(() => {
    const node = document.querySelector<HTMLElement>('[data-testid="node-n0001"]');
    const title = node?.querySelector<HTMLElement>(".canvas-node-title");
    const body = node?.querySelector<HTMLElement>(".canvas-node-body");
    if (!node || !title) return null;
    const nodeRect = node.getBoundingClientRect();
    const titleRect = title.getBoundingClientRect();
    const bodyRect = body?.getBoundingClientRect();
    return {
      titleInside: titleRect.bottom <= nodeRect.bottom + 0.5,
      bodyInside: bodyRect ? bodyRect.bottom <= nodeRect.bottom + 0.5 : true,
      titleLineClamp: window.getComputedStyle(title).getPropertyValue("-webkit-line-clamp")
    };
  });

  expect(clipped).not.toBeNull();
  if (!clipped) return;
  expect(clipped.titleInside).toBe(true);
  expect(clipped.bodyInside).toBe(true);
  expect(Number.parseInt(clipped.titleLineClamp || "0", 10)).toBeGreaterThan(0);
});

test("with body and tags, preview text is line-clamped (not pre-truncated by chips)", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    const body = "This is where next steps should go. Every line should use full width before clipping.";
    const nextDoc = {
      ...state.doc,
      nodes: state.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              title: "Next Steps",
              body,
              tags: ["#green", "#ship"],
              width: 420,
              height: 104
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const preview = page.getByTestId("node-body-n0001");
  await expect(preview).toBeVisible();
  const text = await preview.textContent();
  expect(text?.includes("…")).toBe(false);

  const layout = await page.evaluate(() => {
    const node = document.querySelector<HTMLElement>('[data-testid="node-n0001"]');
    const body = node?.querySelector<HTMLElement>(".canvas-node-body");
    const tags = node?.querySelector<HTMLElement>(".canvas-node-tags");
    if (!node || !body || !tags) return null;
    const nodeRect = node.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const tagsRect = tags.getBoundingClientRect();
    return {
      bodyRightInside: bodyRect.right <= nodeRect.right + 0.5,
      noVerticalOverlap: bodyRect.bottom <= tagsRect.top + 0.5
    };
  });

  expect(layout).not.toBeNull();
  if (!layout) return;
  expect(layout.bodyRightInside).toBe(true);
  expect(layout.noVerticalOverlap).toBe(true);
});

test("tag chips stay bottom-anchored and do not overlap visible text", async ({ page }) => {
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
              width: 620,
              height: 260,
              title:
                "This node is is expanding beyond the boundaries of the node, unlike the node above it. This node is is expanding beyond the boundaries of the node, unlike the node above it.",
              body: "This node is is expanding beyond the boundaries of the node, unlike the node above it. This node is is expanding...",
              tags: ["#blue"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const layout = await page.evaluate(() => {
    const node = document.querySelector<HTMLElement>('[data-testid="node-n0001"]');
    const body = node?.querySelector<HTMLElement>(".canvas-node-body");
    const title = node?.querySelector<HTMLElement>(".canvas-node-title");
    const footer = node?.querySelector<HTMLElement>(".canvas-node-footer");
    const tags = node?.querySelector<HTMLElement>(".canvas-node-tags");
    if (!node || !tags || !footer) return null;
    const nodeRect = node.getBoundingClientRect();
    const textBottom = body
      ? body.getBoundingClientRect().bottom
      : title?.getBoundingClientRect().bottom;
    if (!textBottom) return null;
    const footerRect = footer.getBoundingClientRect();
    return {
      noTextOverlap: textBottom <= footerRect.top + 0.5,
      footerNearBottom: footerRect.bottom >= nodeRect.bottom - 24
    };
  });

  expect(layout).not.toBeNull();
  if (!layout) return;
  expect(layout.noTextOverlap).toBe(true);
  expect(layout.footerNearBottom).toBe(true);
});
