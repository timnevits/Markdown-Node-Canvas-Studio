import { expect, test } from "@playwright/test";

test("two-finger style wheel gesture pans viewport without zooming", async ({ page }) => {
  await page.goto("/");

  const before = await page.evaluate(() => {
    const viewport = window.__MNC_STORE__?.getState().viewport;
    return viewport ? { ...viewport } : null;
  });

  expect(before).not.toBeNull();
  if (!before) return;

  const canvas = page.getByTestId("canvas-root");
  await canvas.dispatchEvent("wheel", {
    deltaX: 24,
    deltaY: 18,
    clientX: 400,
    clientY: 300,
    bubbles: true
  });

  const after = await page.evaluate(() => {
    const viewport = window.__MNC_STORE__?.getState().viewport;
    return viewport ? { ...viewport } : null;
  });

  expect(after).not.toBeNull();
  if (!after) return;

  expect(after.scale).toBe(before.scale);
  expect(after.x).toBeLessThan(before.x);
  expect(after.y).toBeLessThan(before.y);
});
