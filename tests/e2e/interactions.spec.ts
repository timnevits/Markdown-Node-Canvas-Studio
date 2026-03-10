import { expect, test } from "@playwright/test";

test("lasso selects multiple and drag moves selected group", async ({ page }) => {
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 220, y: 220 }, clickCount: 2 });
  await canvas.click({ position: { x: 520, y: 220 }, clickCount: 2 });

  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  if (!canvasBox) return;

  await page.mouse.move(canvasBox.x + 20, canvasBox.y + 20);
  await page.mouse.down();
  await page.mouse.move(canvasBox.x + 900, canvasBox.y + 520);
  await page.mouse.up();

  const selectedBefore = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds.length ?? 0);
  expect(selectedBefore).toBeGreaterThanOrEqual(2);

  const before = await page.evaluate(() => {
    const doc = window.__MNC_STORE__?.getState().doc;
    const left = doc?.nodes.find((n) => n.id === "n0002");
    const right = doc?.nodes.find((n) => n.id === "n0003");
    return {
      left: left ? { x: left.x, y: left.y } : null,
      right: right ? { x: right.x, y: right.y } : null
    };
  });

  await page.mouse.move(220, 220);
  await page.mouse.down();
  await page.mouse.move(320, 280);
  await page.mouse.up();

  const after = await page.evaluate(() => {
    const doc = window.__MNC_STORE__?.getState().doc;
    const left = doc?.nodes.find((n) => n.id === "n0002");
    const right = doc?.nodes.find((n) => n.id === "n0003");
    return {
      left: left ? { x: left.x, y: left.y } : null,
      right: right ? { x: right.x, y: right.y } : null
    };
  });

  expect(before.left).not.toBeNull();
  expect(before.right).not.toBeNull();
  expect(after.left).not.toBeNull();
  expect(after.right).not.toBeNull();

  if (!before.left || !before.right || !after.left || !after.right) return;

  const dxLeft = Math.round(after.left.x - before.left.x);
  const dyLeft = Math.round(after.left.y - before.left.y);
  const dxRight = Math.round(after.right.x - before.right.x);
  const dyRight = Math.round(after.right.y - before.right.y);

  expect(dxLeft).toBe(dxRight);
  expect(dyLeft).toBe(dyRight);
  expect(Math.abs(dxLeft)).toBeGreaterThan(0);
  expect(Math.abs(dyLeft)).toBeGreaterThan(0);
});

test("command-click adds to selection and command-drag moves all selected nodes", async ({ page }) => {
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 240, y: 230 }, clickCount: 2 });
  await canvas.click({ position: { x: 600, y: 230 }, clickCount: 2 });

  await page.getByTestId("node-n0002").click();
  await page.keyboard.down("Meta");
  await page.getByTestId("node-n0003").click();
  await page.keyboard.up("Meta");

  const selected = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds ?? []);
  expect(selected).toContain("n0002");
  expect(selected).toContain("n0003");

  const before = await page.evaluate(() => {
    const doc = window.__MNC_STORE__?.getState().doc;
    const a = doc?.nodes.find((n) => n.id === "n0002");
    const b = doc?.nodes.find((n) => n.id === "n0003");
    return {
      a: a ? { x: a.x, y: a.y } : null,
      b: b ? { x: b.x, y: b.y } : null
    };
  });

  const nodeB = page.getByTestId("node-n0003");
  const box = await nodeB.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  await page.keyboard.down("Meta");
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 130, box.y + 90);
  await page.mouse.up();
  await page.keyboard.up("Meta");

  const after = await page.evaluate(() => {
    const doc = window.__MNC_STORE__?.getState().doc;
    const a = doc?.nodes.find((n) => n.id === "n0002");
    const b = doc?.nodes.find((n) => n.id === "n0003");
    return {
      a: a ? { x: a.x, y: a.y } : null,
      b: b ? { x: b.x, y: b.y } : null
    };
  });

  expect(before.a).not.toBeNull();
  expect(before.b).not.toBeNull();
  expect(after.a).not.toBeNull();
  expect(after.b).not.toBeNull();
  if (!before.a || !before.b || !after.a || !after.b) return;

  const dxA = Math.round(after.a.x - before.a.x);
  const dyA = Math.round(after.a.y - before.a.y);
  const dxB = Math.round(after.b.x - before.b.x);
  const dyB = Math.round(after.b.y - before.b.y);

  expect(Math.abs(dxB)).toBeGreaterThan(0);
  expect(Math.abs(dyB)).toBeGreaterThan(0);
  expect(dxA).toBe(dxB);
  expect(dyA).toBe(dyB);
});

test("lasso uses full containment by default and Option-drag switches to intersect mode", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: [
        { id: "n0001", title: "A", body: "", x: 100, y: 100, width: 180, height: 120, tags: [] },
        { id: "n0002", title: "B", body: "", x: 320, y: 100, width: 180, height: 120, tags: [] }
      ],
      edges: []
    };
    window.__MNC_STORE__?.setState({
      doc: nextDoc,
      selectedIds: [],
      selectedEdgeId: null,
      viewport: { x: 0, y: 0, scale: 1 }
    });
  });

  const canvas = page.getByTestId("canvas-root");
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  const start = { x: box.x + 80, y: box.y + 80 };
  const end = { x: box.x + 380, y: box.y + 250 };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y);
  await page.mouse.up();

  const containSelected = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds ?? []);
  expect([...containSelected].sort()).toEqual(["n0001"]);

  await page.keyboard.down("Alt");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y);
  await page.mouse.up();
  await page.keyboard.up("Alt");

  const intersectSelected = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds ?? []);
  expect([...intersectSelected].sort()).toEqual(["n0001", "n0002"]);
});

test("lasso still commits when mouse is released over a node", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const nextDoc = {
      ...store.doc,
      nodes: [
        { id: "n0001", title: "A", body: "", x: 120, y: 120, width: 180, height: 120, tags: [] },
        { id: "n0002", title: "B", body: "", x: 420, y: 120, width: 180, height: 120, tags: [] }
      ],
      edges: []
    };
    window.__MNC_STORE__?.setState({
      doc: nextDoc,
      selectedIds: [],
      selectedEdgeId: null,
      viewport: { x: 0, y: 0, scale: 1 }
    });
  });

  const canvas = page.getByTestId("canvas-root");
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  await page.keyboard.down("Alt");
  await page.mouse.move(box.x + 80, box.y + 80);
  await page.mouse.down();
  const nodeBox = await page.getByTestId("node-n0002").boundingBox();
  expect(nodeBox).not.toBeNull();
  if (!nodeBox) return;
  await page.mouse.move(nodeBox.x + nodeBox.width / 2, nodeBox.y + nodeBox.height / 2);
  await page.mouse.up();
  await page.keyboard.up("Alt");

  const selected = await page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds ?? []);
  expect([...selected].sort()).toEqual(["n0001", "n0002"]);
});
