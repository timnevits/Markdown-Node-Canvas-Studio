import { expect, test } from "@playwright/test";

test("selected edge can be removed", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: [
        { id: "n0001", title: "A", body: "", x: 120, y: 160, width: 180, height: 120, tags: [] },
        { id: "n0002", title: "B", body: "", x: 480, y: 160, width: 180, height: 120, tags: [] }
      ],
      edges: [{ source: "n0001", target: "n0002", directed: true }]
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: [], selectedEdgeId: null, viewport: { x: 0, y: 0, scale: 1 } });
  });

  const markerEnd = await page.evaluate(() => {
    const edge = document.querySelector('[data-testid="edge-n0001-n0002"]') as SVGPathElement | null;
    return edge?.getAttribute("marker-end") ?? null;
  });
  expect(markerEnd).toContain("edge-arrow-front");

  await page.evaluate(() => {
    window.__MNC_STORE__?.getState().selectEdge("n0001->n0002!");
  });

  const selectedBefore = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedEdgeId ?? null);
  expect(selectedBefore).toBe("n0001->n0002!");

  await page.evaluate(() => {
    window.__MNC_STORE__?.getState().deleteSelectedEdge();
  });
  await expect(page.getByTestId("edge-n0001-n0002")).toHaveCount(0);
});

test("pressing Enter on selected node starts inline title edit", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("node-n0001").click();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("node-title-editor-n0001")).toBeVisible();
});

test("edge stroke width scales with zoom level", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: [
        { id: "n0001", title: "A", body: "", x: 120, y: 160, width: 180, height: 120, tags: [] },
        { id: "n0002", title: "B", body: "", x: 480, y: 160, width: 180, height: 120, tags: [] }
      ],
      edges: [{ source: "n0001", target: "n0002", directed: true }]
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, viewport: { x: 0, y: 0, scale: 1 } });
  });

  const widthAtOne = await page.evaluate(() => {
    const edge = document.querySelector('[data-testid="edge-n0001-n0002"]') as SVGPathElement | null;
    return edge ? Number.parseFloat(edge.getAttribute("stroke-width") ?? "0") : 0;
  });

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    store.setViewport({ scale: 1.75 });
  });

  const widthAtZoom = await page.evaluate(() => {
    const edge = document.querySelector('[data-testid="edge-n0001-n0002"]') as SVGPathElement | null;
    return edge ? Number.parseFloat(edge.getAttribute("stroke-width") ?? "0") : 0;
  });

  expect(widthAtZoom).toBeGreaterThan(widthAtOne);
});

test("link handle appears when cursor is near node bottom-center, including below node", async ({ page }) => {
  await page.goto("/");

  const node = page.getByTestId("node-n0001");
  const box = await node.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  await page.mouse.move(box.x + box.width / 2, box.y + box.height + 10);
  await expect(page.getByTestId("node-link-handle-n0001")).toBeVisible();
});

test("link handle also appears when cursor is over node body", async ({ page }) => {
  await page.goto("/");

  const node = page.getByTestId("node-n0001");
  const box = await node.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByTestId("node-link-handle-n0001")).toBeVisible();
});

test("edge arrow markers use strokeWidth units for zoom scaling", async ({ page }) => {
  await page.goto("/");

  const markerUnits = await page.evaluate(() => {
    const marker = document.querySelector("marker#edge-arrow-front");
    return marker?.getAttribute("markerUnits") ?? null;
  });
  expect(markerUnits).toBe("strokeWidth");
});

test("selecting a body-link edge deselects the source node and keeps the edge visible", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      documentState: {
        ...(store.doc.documentState ?? {}),
        alwaysShowBodyLinks: false
      },
      nodes: [
        { id: "n0001", title: "Source", body: "Go to [[Target]].", x: 120, y: 160, width: 220, height: 140, tags: [] },
        { id: "n0002", title: "Target", body: "", x: 500, y: 160, width: 220, height: 140, tags: [] }
      ],
      edges: []
    };
    window.__MNC_STORE__?.setState({
      doc: nextDoc,
      selectedIds: ["n0001"],
      selectedEdgeId: null,
      viewport: { x: 0, y: 0, scale: 1 }
    });
  });

  await expect(page.getByTestId("edge-n0001-n0002")).toHaveCount(1);
  await page.evaluate(() => {
    window.__MNC_STORE__?.getState().selectEdge("n0001->n0002!|body|0");
  });

  const state = await page.evaluate(() => ({
    selectedIds: window.__MNC_STORE__?.getState().selectedIds ?? [],
    selectedEdgeId: window.__MNC_STORE__?.getState().selectedEdgeId ?? null
  }));
  expect(state.selectedIds).toEqual([]);
  expect(state.selectedEdgeId).toBe("n0001->n0002!|body|0");
  await expect(page.getByTestId("edge-n0001-n0002")).toHaveCount(1);
});

test("double-clicking a directed edge centers the destination node", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: [
        { id: "n0001", title: "A", body: "", x: 120, y: 160, width: 180, height: 120, tags: [] },
        { id: "n0002", title: "B", body: "", x: 980, y: 520, width: 180, height: 120, tags: [] }
      ],
      edges: [{ source: "n0001", target: "n0002", directed: true }]
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"], selectedEdgeId: null, viewport: { x: 0, y: 0, scale: 1 } });
  });

  await page.locator(".canvas-edge-hit-path").first().dblclick({ force: true });

  const result = await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    const node = state?.doc.nodes.find((entry) => entry.id === "n0002");
    if (!state || !node) return null;
    const centerX = (node.x + node.width / 2) * state.viewport.scale + state.viewport.x;
    const centerY = (node.y + node.height / 2) * state.viewport.scale + state.viewport.y;
    const root = document.querySelector('[data-testid="canvas-root"]') as HTMLElement | null;
    const rootRect = root?.getBoundingClientRect();
    return {
      selectedIds: state.selectedIds,
      centerX,
      centerY,
      expectedCenterX: rootRect ? rootRect.width / 2 : null,
      expectedCenterY: rootRect ? rootRect.height / 2 : null
    };
  });

  expect(result).not.toBeNull();
  if (!result) return;
  expect(result.selectedIds).toEqual(["n0002"]);
  expect(Math.round(result.centerX)).toBe(Math.round(result.expectedCenterX ?? result.centerX));
  expect(Math.round(result.centerY)).toBe(Math.round(result.expectedCenterY ?? result.centerY));
});

test("plain click on a node body preview wiki link follows it", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: [
        { id: "n0001", title: "Source", body: "Visit [[Target]].", x: 120, y: 160, width: 220, height: 140, tags: [] },
        { id: "n0002", title: "Target", body: "", x: 980, y: 520, width: 220, height: 140, tags: [] }
      ],
      edges: []
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"], selectedEdgeId: null, viewport: { x: 0, y: 0, scale: 1 } });
  });

  await page.locator('[data-testid="node-body-n0001"] .canvas-node-body-link-resolved').click();

  const result = await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    const node = state?.doc.nodes.find((entry) => entry.id === "n0002");
    const root = document.querySelector('[data-testid="canvas-root"]') as HTMLElement | null;
    const rootRect = root?.getBoundingClientRect();
    if (!state || !node) return null;
    return {
      selectedIds: state.selectedIds,
      centerX: (node.x + node.width / 2) * state.viewport.scale + state.viewport.x,
      centerY: (node.y + node.height / 2) * state.viewport.scale + state.viewport.y,
      expectedCenterX: rootRect ? rootRect.width / 2 : null,
      expectedCenterY: rootRect ? rootRect.height / 2 : null
    };
  });

  expect(result).not.toBeNull();
  if (!result) return;
  expect(result.selectedIds).toEqual(["n0002"]);
  expect(Math.round(result.centerX)).toBe(Math.round(result.expectedCenterX ?? result.centerX));
  expect(Math.round(result.centerY)).toBe(Math.round(result.expectedCenterY ?? result.centerY));
});

test("multi-node selection highlights only enclosed edges", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: [
        { id: "n0001", title: "A", body: "", x: 120, y: 160, width: 180, height: 120, tags: [] },
        { id: "n0002", title: "B", body: "", x: 480, y: 160, width: 180, height: 120, tags: [] },
        { id: "n0003", title: "C", body: "", x: 840, y: 160, width: 180, height: 120, tags: [] }
      ],
      edges: [
        { source: "n0001", target: "n0002", directed: true },
        { source: "n0002", target: "n0003", directed: true }
      ]
    };
    window.__MNC_STORE__?.setState({
      doc: nextDoc,
      selectedIds: ["n0001", "n0002"],
      selectedEdgeId: null,
      viewport: { x: 0, y: 0, scale: 1 }
    });
  });

  const styles = await page.evaluate(() => {
    const enclosed = document.querySelector('[data-testid="edge-n0001-n0002"]') as SVGPathElement | null;
    const external = document.querySelector('[data-testid="edge-n0002-n0003"]') as SVGPathElement | null;
    return {
      enclosedStroke: enclosed?.getAttribute("stroke") ?? null,
      enclosedMarker: enclosed?.getAttribute("marker-end") ?? null,
      externalStroke: external?.getAttribute("stroke") ?? null,
      externalMarker: external?.getAttribute("marker-end") ?? null
    };
  });

  expect(styles.enclosedStroke).toBe("#2563eb");
  expect(styles.enclosedMarker).toContain("selected");
  expect(styles.externalStroke).toBe("#334155");
  expect(styles.externalMarker).toContain("edge-arrow-front");
  expect(styles.externalMarker).not.toContain("selected");
});
