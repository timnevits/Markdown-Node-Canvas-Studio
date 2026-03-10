import { expect, test } from "@playwright/test";

test("rendered edge endpoints align with node boundary anchors", async ({ page }) => {
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 260, y: 240 }, clickCount: 2 });
  await canvas.click({ position: { x: 760, y: 240 }, clickCount: 2 });

  const leftNode = page.getByTestId("node-n0002");
  const rightNode = page.getByTestId("node-n0003");
  const leftBox = await leftNode.boundingBox();
  const rightBox = await rightNode.boundingBox();
  expect(leftBox).not.toBeNull();
  expect(rightBox).not.toBeNull();
  if (!leftBox || !rightBox) return;

  await page.keyboard.down("Alt");
  await page.mouse.move(leftBox.x + leftBox.width / 2, leftBox.y + leftBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(rightBox.x + rightBox.width / 2, rightBox.y + rightBox.height / 2);
  await page.mouse.up();
  await page.keyboard.up("Alt");

  const info = await page.evaluate(() => {
    const edge = document.querySelector('[data-testid="edge-n0002-n0003"]') as SVGPathElement | null;
    const leftNode = document.querySelector('[data-node-id="n0002"]') as HTMLElement | null;
    const rightNode = document.querySelector('[data-node-id="n0003"]') as HTMLElement | null;
    const svg = document.querySelector('[data-testid="edge-layer-front"]') as SVGSVGElement | null;

    if (!edge || !leftNode || !rightNode || !svg) return null;

    const leftRect = leftNode.getBoundingClientRect();
    const rightRect = rightNode.getBoundingClientRect();

    const total = edge.getTotalLength();
    if (!Number.isFinite(total) || total <= 0) return null;
    const p1 = edge.getPointAtLength(0);
    const p2 = edge.getPointAtLength(total);
    const matrix = edge.getScreenCTM();
    if (!matrix) return null;
    const s1 = new DOMPoint(p1.x, p1.y).matrixTransform(matrix);
    const s2 = new DOMPoint(p2.x, p2.y).matrixTransform(matrix);

    return {
      renderedX1: s1.x,
      renderedY1: s1.y,
      renderedX2: s2.x,
      renderedY2: s2.y,
      leftRightEdgeX: leftRect.right,
      leftMidY: leftRect.top + leftRect.height / 2,
      rightLeftEdgeX: rightRect.left,
      rightMidY: rightRect.top + rightRect.height / 2
    };
  });

  expect(info).not.toBeNull();
  if (!info) return;

  expect(Math.abs(info.renderedX1 - info.leftRightEdgeX)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(info.renderedY1 - info.leftMidY)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(info.renderedX2 - info.rightLeftEdgeX)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(info.renderedY2 - info.rightMidY)).toBeLessThanOrEqual(1.5);
});

test("edge layer stays behind node layer", async ({ page }) => {
  await page.goto("/");

  const order = await page.evaluate(() => {
    const edgeBack = document.querySelector('[data-testid="edge-layer-back"]');
    const worldMagnetic = document.querySelector('[data-testid="world-layer-magnetic"]');
    const edgeFront = document.querySelector('[data-testid="edge-layer-front"]');
    const worldRegular = document.querySelector('[data-testid="world-layer-regular"]');
    if (!edgeBack || !worldMagnetic || !edgeFront || !worldRegular) return null;

    const edgeBackStyle = getComputedStyle(edgeBack);
    const worldMagneticStyle = getComputedStyle(worldMagnetic);
    const edgeFrontStyle = getComputedStyle(edgeFront);
    const worldRegularStyle = getComputedStyle(worldRegular);
    return {
      edgeBackZ: Number.parseInt(edgeBackStyle.zIndex || "0", 10),
      worldMagneticZ: Number.parseInt(worldMagneticStyle.zIndex || "0", 10),
      edgeFrontZ: Number.parseInt(edgeFrontStyle.zIndex || "0", 10),
      worldRegularZ: Number.parseInt(worldRegularStyle.zIndex || "0", 10)
    };
  });

  expect(order).not.toBeNull();
  if (!order) return;
  expect(order.edgeBackZ).toBeLessThan(order.worldMagneticZ);
  expect(order.worldMagneticZ).toBeLessThan(order.edgeFrontZ);
  expect(order.edgeFrontZ).toBeLessThan(order.worldRegularZ);
});

test("body links and explicit edges to the same target render as separate offset lanes", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    window.__MNC_STORE__?.setState({
      selectedIds: ["n0001"],
      selectedEdgeId: null,
      doc: {
        title: "Parallel Edges",
        versionMajor: 0,
        versionMinor: 3,
        raw: "",
        documentState: { alwaysShowBodyLinks: true },
        styles: [],
        rules: [],
        nodes: [
          { id: "n0001", title: "Source", body: "See [[Target]]", x: 120, y: 120, width: 220, height: 140, tags: [] },
          { id: "n0002", title: "Target", body: "", x: 520, y: 220, width: 220, height: 120, tags: [] }
        ],
        edges: [{ source: "n0001", target: "n0002", directed: true }]
      }
    });
  });

  const info = await page.evaluate(() => {
    const explicit = document.querySelector('[data-testid="edge-n0001-n0002"]') as SVGPathElement | null;
    const body = document.querySelector('[data-testid="edge-body-n0001-n0002"]') as SVGPathElement | null;
    if (!explicit || !body) return null;
    const explicitMid = explicit.getPointAtLength(explicit.getTotalLength() / 2);
    const bodyMid = body.getPointAtLength(body.getTotalLength() / 2);
    return {
      explicitStroke: explicit.getAttribute("stroke-dasharray"),
      bodyStroke: body.getAttribute("stroke-dasharray"),
      deltaX: Math.abs(explicitMid.x - bodyMid.x),
      deltaY: Math.abs(explicitMid.y - bodyMid.y)
    };
  });

  expect(info).not.toBeNull();
  if (!info) return;
  expect(info.explicitStroke).toBeNull();
  expect(info.bodyStroke).toBe("8 7");
  expect(info.deltaX + info.deltaY).toBeGreaterThan(4);
});

test("self-referential body links render as visible loop edges", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    window.__MNC_STORE__?.setState({
      selectedIds: ["n0001"],
      selectedEdgeId: null,
      doc: {
        title: "Self Loop",
        versionMajor: 0,
        versionMinor: 3,
        raw: "",
        documentState: { alwaysShowBodyLinks: true },
        styles: [],
        rules: [],
        nodes: [{ id: "n0001", title: "Loop", body: "Repeat [[Loop]]", x: 220, y: 160, width: 240, height: 150, tags: [] }],
        edges: []
      }
    });
  });

  const loop = page.getByTestId("edge-n0001-n0001");
  await expect(loop).toBeVisible();

  const bbox = await page.evaluate(() => {
    const edge = document.querySelector('[data-testid="edge-n0001-n0001"]') as SVGPathElement | null;
    if (!edge) return null;
    const box = edge.getBBox();
    return { width: box.width, height: box.height };
  });

  expect(bbox).not.toBeNull();
  if (!bbox) return;
  expect(bbox.width).toBeGreaterThan(20);
  expect(bbox.height).toBeGreaterThan(20);
});
