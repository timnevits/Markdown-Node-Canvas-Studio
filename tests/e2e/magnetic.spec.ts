import { expect, test } from "@playwright/test";

test("tag inspector magnetic checkbox controls magnetic layer membership", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("inspector-mode-style").click();
  await page.getByTestId("style-tag-trigger").click();
  await page.getByTestId("style-tag-input").fill("mag");
  await page.getByTestId("style-tag-input").press("Enter");
  await expect(page.getByTestId("style-rename-input")).toHaveValue("mag");
  await page.locator("#tag-magnetic-mode").selectOption("on");

  await page.getByTestId("inspector-mode-node").click();
  await page.getByTestId("node-n0001").click();
  await page.getByTestId("inspector-title").click();
  await page.getByTestId("inspector-title").fill("Start #mag");
  await page.getByTestId("canvas-root").click({ position: { x: 30, y: 30 } });

  const membership = await page.evaluate(() => {
    const inMagnetic = Boolean(
      document.querySelector('[data-testid="world-layer-magnetic"] [data-node-id="n0001"]')
    );
    const inRegular = Boolean(
      document.querySelector('[data-testid="world-layer-regular"] [data-node-id="n0001"]')
    );
    return { inMagnetic, inRegular };
  });

  expect(membership.inMagnetic).toBe(true);
  expect(membership.inRegular).toBe(false);
});

test("magnetic node is always drawn behind regular nodes", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    const nextDoc = {
      ...state.doc,
      styles: [
        ...(state.doc.styles ?? []),
        { name: "#mag", props: { magnetic: "true" } }
      ],
      nodes: [
        {
          id: "n0001",
          title: "Magnetic",
          body: "",
          x: 120,
          y: 120,
          width: 260,
          height: 180,
          tags: ["#mag"]
        },
        {
          id: "n0002",
          title: "Regular",
          body: "",
          x: 180,
          y: 170,
          width: 220,
          height: 120,
          tags: []
        }
      ]
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: ["n0001"] });
  });

  const topNodeId = await page.evaluate(() => {
    const hit = document.elementFromPoint(260, 220) as HTMLElement | null;
    return hit?.closest("[data-node-id]")?.getAttribute("data-node-id") ?? null;
  });

  expect(topNodeId).toBe("n0002");
});

test("dragging a magnetic node moves touching nodes with it", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    const nextDoc = {
      ...state.doc,
      styles: [
        ...(state.doc.styles ?? []),
        { name: "#mag", props: { magnetic: "true" } }
      ],
      nodes: [
        {
          id: "n0001",
          title: "Magnetic",
          body: "",
          x: 140,
          y: 140,
          width: 220,
          height: 140,
          tags: ["#mag"]
        },
        {
          id: "n0002",
          title: "Touching",
          body: "",
          x: 330,
          y: 180,
          width: 180,
          height: 120,
          tags: []
        },
        {
          id: "n0003",
          title: "Far",
          body: "",
          x: 700,
          y: 360,
          width: 180,
          height: 120,
          tags: []
        }
      ]
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: [] });
  });

  const before = await page.evaluate(() => {
    const doc = window.__MNC_STORE__?.getState().doc;
    if (!doc) return { m: null, t: null, f: null };
    const m = doc.nodes.find((n) => n.id === "n0001");
    const t = doc.nodes.find((n) => n.id === "n0002");
    const f = doc.nodes.find((n) => n.id === "n0003");
    return {
      m: m ? { x: m.x, y: m.y } : null,
      t: t ? { x: t.x, y: t.y } : null,
      f: f ? { x: f.x, y: f.y } : null
    };
  });

  const magnetic = page.getByTestId("node-n0001");
  const box = await magnetic.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 110);
  await page.mouse.up();

  const after = await page.evaluate(() => {
    const doc = window.__MNC_STORE__?.getState().doc;
    if (!doc) return { m: null, t: null, f: null };
    const m = doc.nodes.find((n) => n.id === "n0001");
    const t = doc.nodes.find((n) => n.id === "n0002");
    const f = doc.nodes.find((n) => n.id === "n0003");
    return {
      m: m ? { x: m.x, y: m.y } : null,
      t: t ? { x: t.x, y: t.y } : null,
      f: f ? { x: f.x, y: f.y } : null
    };
  });

  expect(before.m).not.toBeNull();
  expect(before.t).not.toBeNull();
  expect(before.f).not.toBeNull();
  expect(after.m).not.toBeNull();
  expect(after.t).not.toBeNull();
  expect(after.f).not.toBeNull();
  if (!before.m || !before.t || !before.f || !after.m || !after.t || !after.f) return;

  const dxM = Math.round(after.m.x - before.m.x);
  const dyM = Math.round(after.m.y - before.m.y);
  const dxT = Math.round(after.t.x - before.t.x);
  const dyT = Math.round(after.t.y - before.t.y);
  const dxF = Math.round(after.f.x - before.f.x);
  const dyF = Math.round(after.f.y - before.f.y);

  expect(Math.abs(dxM)).toBeGreaterThan(0);
  expect(Math.abs(dyM)).toBeGreaterThan(0);
  expect(dxT).toBe(dxM);
  expect(dyT).toBe(dyM);
  expect(dxF).toBe(0);
  expect(dyF).toBe(0);
});

test("magnetic nodes do not drag other touching magnetic nodes", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    const nextDoc = {
      ...state.doc,
      styles: [
        ...(state.doc.styles ?? []),
        { name: "#mag", props: { magnetic: "true" } }
      ],
      nodes: [
        {
          id: "n0001",
          title: "Mag A",
          body: "",
          x: 140,
          y: 140,
          width: 220,
          height: 140,
          tags: ["#mag"]
        },
        {
          id: "n0002",
          title: "Mag B",
          body: "",
          x: 330,
          y: 180,
          width: 180,
          height: 120,
          tags: ["#mag"]
        }
      ]
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: [] });
  });

  const before = await page.evaluate(() => {
    const doc = window.__MNC_STORE__?.getState().doc;
    if (!doc) return null;
    const a = doc.nodes.find((n) => n.id === "n0001");
    const b = doc.nodes.find((n) => n.id === "n0002");
    return a && b ? { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } } : null;
  });
  expect(before).not.toBeNull();
  if (!before) return;

  const magnetic = page.getByTestId("node-n0001");
  const box = await magnetic.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 110);
  await page.mouse.up();

  const after = await page.evaluate(() => {
    const doc = window.__MNC_STORE__?.getState().doc;
    if (!doc) return null;
    const a = doc.nodes.find((n) => n.id === "n0001");
    const b = doc.nodes.find((n) => n.id === "n0002");
    return a && b ? { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } } : null;
  });
  expect(after).not.toBeNull();
  if (!after) return;

  expect(Math.round(after.a.x - before.a.x)).not.toBe(0);
  expect(Math.round(after.a.y - before.a.y)).not.toBe(0);
  expect(Math.round(after.b.x - before.b.x)).toBe(0);
  expect(Math.round(after.b.y - before.b.y)).toBe(0);
});

test("touching node keeps a single magnet owner until intentionally rebound", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    const nextDoc = {
      ...state.doc,
      styles: [
        ...(state.doc.styles ?? []),
        { name: "#mag", props: { magnetic: "true" } }
      ],
      nodes: [
        {
          id: "n0001",
          title: "Mag A",
          body: "",
          x: 100,
          y: 140,
          width: 220,
          height: 140,
          tags: ["#mag"]
        },
        {
          id: "n0002",
          title: "Child",
          body: "",
          x: 290,
          y: 180,
          width: 180,
          height: 120,
          tags: []
        },
        {
          id: "n0003",
          title: "Mag B",
          body: "",
          x: 600,
          y: 180,
          width: 180,
          height: 120,
          tags: ["#mag"]
        }
      ]
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: [] });
  });

  const moveNodeBy = async (testId: string, dx: number, dy: number) => {
    const locator = page.getByTestId(testId);
    const box = await locator.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 40 + dx, box.y + 40 + dy);
    await page.mouse.up();
  };

  const before = await page.evaluate(() => {
    const doc = window.__MNC_STORE__?.getState().doc;
    if (!doc) return null;
    const child = doc.nodes.find((n) => n.id === "n0002");
    return child ? { x: child.x, y: child.y } : null;
  });
  expect(before).not.toBeNull();
  if (!before) return;

  await moveNodeBy("node-n0003", -150, 0);

  const afterMovingB = await page.evaluate(() => {
    const doc = window.__MNC_STORE__?.getState().doc;
    if (!doc) return null;
    const child = doc.nodes.find((n) => n.id === "n0002");
    return child ? { x: child.x, y: child.y } : null;
  });
  expect(afterMovingB).not.toBeNull();
  if (!afterMovingB) return;
  expect(Math.round(afterMovingB.x - before.x)).toBe(0);
  expect(Math.round(afterMovingB.y - before.y)).toBe(0);

  await moveNodeBy("node-n0002", 170, 0);
  const afterRebind = await page.evaluate(() => {
    const doc = window.__MNC_STORE__?.getState().doc;
    if (!doc) return null;
    const child = doc.nodes.find((n) => n.id === "n0002");
    return child ? { x: child.x, y: child.y } : null;
  });
  expect(afterRebind).not.toBeNull();
  if (!afterRebind) return;

  await moveNodeBy("node-n0003", 90, 20);
  const afterSecondMoveB = await page.evaluate(() => {
    const doc = window.__MNC_STORE__?.getState().doc;
    if (!doc) return null;
    const child = doc.nodes.find((n) => n.id === "n0002");
    return child ? { x: child.x, y: child.y } : null;
  });
  expect(afterSecondMoveB).not.toBeNull();
  if (!afterSecondMoveB) return;
  expect(Math.round(afterSecondMoveB.x - afterRebind.x)).toBe(90);
  expect(Math.round(afterSecondMoveB.y - afterRebind.y)).toBe(20);
});

test("overlap shift animation applies only when a regular node is dragged over a magnetic target", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    const nextDoc = {
      ...state.doc,
      styles: [
        ...(state.doc.styles ?? []),
        { name: "#mag", props: { magnetic: "true" } }
      ],
      nodes: [
        { id: "n0001", title: "Drag", body: "", x: 120, y: 120, width: 180, height: 120, tags: [] },
        { id: "n0002", title: "Regular", body: "", x: 360, y: 120, width: 180, height: 120, tags: [] }
      ]
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: [] });
  });

  const dragNode = page.getByTestId("node-n0001");
  const dragBox = await dragNode.boundingBox();
  expect(dragBox).not.toBeNull();
  if (!dragBox) return;

  await page.mouse.move(dragBox.x + 40, dragBox.y + 40);
  await page.mouse.down();
  await page.mouse.move(dragBox.x + 260, dragBox.y + 40);

  await expect(page.getByTestId("node-n0002")).not.toHaveClass(/shift-behind/);
  await page.mouse.up();

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    const nextDoc = {
      ...state.doc,
      nodes: state.doc.nodes.map((node) => (node.id === "n0002" ? { ...node, tags: ["#mag"] } : node))
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: [] });
  });

  const dragBox2 = await dragNode.boundingBox();
  expect(dragBox2).not.toBeNull();
  if (!dragBox2) return;
  await page.mouse.move(dragBox2.x + 40, dragBox2.y + 40);
  await page.mouse.down();
  await page.mouse.move(dragBox2.x + 180, dragBox2.y + 40);

  await expect(page.getByTestId("node-n0002")).toHaveClass(/shift-behind/);
  await page.mouse.up();
});

test("dragging one magnetic node over another does not trigger shift animation", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    const nextDoc = {
      ...state.doc,
      styles: [
        ...(state.doc.styles ?? []),
        { name: "#mag", props: { magnetic: "true" } }
      ],
      nodes: [
        { id: "n0001", title: "Mag A", body: "", x: 120, y: 120, width: 180, height: 120, tags: ["#mag"] },
        { id: "n0002", title: "Mag B", body: "", x: 360, y: 120, width: 180, height: 120, tags: ["#mag"] }
      ]
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: [] });
  });

  const dragNode = page.getByTestId("node-n0001");
  const dragBox = await dragNode.boundingBox();
  expect(dragBox).not.toBeNull();
  if (!dragBox) return;

  await page.mouse.move(dragBox.x + 40, dragBox.y + 40);
  await page.mouse.down();
  await page.mouse.move(dragBox.x + 260, dragBox.y + 40);

  await expect(page.getByTestId("node-n0002")).not.toHaveClass(/shift-behind/);
  await page.mouse.up();
});

test("clicking a node over a magnetic node does not trigger shift animation without dragging", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    const nextDoc = {
      ...state.doc,
      styles: [
        ...(state.doc.styles ?? []),
        { name: "#mag", props: { magnetic: "true" } }
      ],
      nodes: [
        { id: "n0001", title: "Top", body: "", x: 160, y: 140, width: 180, height: 120, tags: [] },
        { id: "n0002", title: "Mag", body: "", x: 200, y: 170, width: 220, height: 140, tags: ["#mag"] }
      ]
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc, selectedIds: [], selectedEdgeId: null });
  });

  const topNode = page.getByTestId("node-n0001");
  await topNode.click();
  await expect(page.getByTestId("node-n0002")).not.toHaveClass(/shift-behind/);
});
