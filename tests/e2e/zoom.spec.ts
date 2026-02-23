import { expect, test } from "@playwright/test";

test("pinch-style zoom keeps cursor world point fixed on screen", async ({ page }) => {
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 500, y: 260 }, clickCount: 2 });

  const before = await page.evaluate(() => {
    const node = document.querySelector('[data-testid="node-n0002"]') as HTMLElement | null;
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return {
      cx: rect.left + rect.width / 2,
      cy: rect.top + rect.height / 2
    };
  });

  expect(before).not.toBeNull();
  if (!before) return;

  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  if (!canvasBox) return;

  await canvas.dispatchEvent("wheel", {
    deltaY: -120,
    clientX: before.cx,
    clientY: before.cy,
    ctrlKey: true,
    bubbles: true
  });

  const after = await page.evaluate(() => {
    const node = document.querySelector('[data-testid="node-n0002"]') as HTMLElement | null;
    const scale = window.__MNC_STORE__?.getState().viewport.scale ?? 1;
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return {
      cx: rect.left + rect.width / 2,
      cy: rect.top + rect.height / 2,
      scale
    };
  });

  expect(after).not.toBeNull();
  if (!after) return;

  expect(after.scale).toBeGreaterThan(1);
  expect(Math.abs(after.cx - before.cx)).toBeLessThanOrEqual(2);
  expect(Math.abs(after.cy - before.cy)).toBeLessThanOrEqual(2);
});

test("tag popover size remains zoom invariant", async ({ page }) => {
  await page.goto("/");

  const node = page.getByTestId("node-n0001");
  const nodeBox = await node.boundingBox();
  expect(nodeBox).not.toBeNull();
  if (!nodeBox) return;
  await page.mouse.move(nodeBox.x + nodeBox.width / 2, nodeBox.y + nodeBox.height / 2);
  const handle = page.getByTestId("node-tag-handle-n0001");
  await expect(handle).toBeVisible({ timeout: 5000 });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await handle.evaluate((element: HTMLElement) => {
      element.click();
    });
    const visible = await page.getByTestId("node-tag-popover-n0001").isVisible().catch(() => false);
    if (visible) break;
    await node.hover();
  }

  const popover = page.getByTestId("node-tag-popover-n0001");
  await expect(popover).toBeVisible();
  const before = await popover.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;

  await page.getByTestId("canvas-root").dispatchEvent("wheel", {
    deltaY: -180,
    clientX: before.x + before.width / 2,
    clientY: before.y + before.height / 2,
    ctrlKey: true,
    bubbles: true
  });

  await expect(popover).toBeVisible();
  const after = await popover.boundingBox();
  expect(after).not.toBeNull();
  if (!after) return;

  expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(2);
});
