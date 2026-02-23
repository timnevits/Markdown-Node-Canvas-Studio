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
