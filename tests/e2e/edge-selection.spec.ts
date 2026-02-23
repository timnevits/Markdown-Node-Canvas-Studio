import { expect, test } from "@playwright/test";

test("clicking an edge selects it and Delete removes it", async ({ page }) => {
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
    const hitPath = document.querySelector(".canvas-edge-hit-path") as SVGPathElement | null;
    if (!hitPath) return;
    hitPath.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    hitPath.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
  });

  const selectedBefore = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedEdgeId ?? null);
  expect(selectedBefore).toBe("n0001|>|n0002|");

  await page.keyboard.press("Delete");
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
